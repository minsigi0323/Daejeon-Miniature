/* Package the 108 bus prototype using Node/Python standard libraries only. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const workspace = path.resolve(__dirname, '..');
const project = path.join(__dirname, 'bus108');
const dist = path.join(project, 'dist');
const outputs = path.join(workspace, 'outputs');

function attribute(attributes, name) {
  const expression = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i');
  const match = expression.exec(attributes);
  return match ? match[1] ?? match[2] ?? match[3] : null;
}

function localPath(base, reference, allowedRoot) {
  if (!reference || /^(?:[a-z][a-z\d+.-]*:|\/\/|\/)/i.test(reference)) {
    throw new Error('Only local release assets can be bundled: ' + reference);
  }
  const referencePath = decodeURIComponent(reference.split(/[?#]/, 1)[0]);
  const resolved = path.resolve(base, referencePath);
  const relative = path.relative(allowedRoot, resolved);
  if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
    throw new Error('Asset escapes the release directory: ' + reference);
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) throw new Error('Missing release asset: ' + resolved);
  if (fs.lstatSync(resolved).isSymbolicLink()) throw new Error('Release assets must not be symbolic links: ' + reference);
  return resolved;
}

function inlineCss(css, cssDirectory, allowedRoot) {
  if (/@import\b/i.test(css)) throw new Error('CSS @import must be resolved before release.');
  const mimeTypes = { '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
  return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)]*))\s*\)/gi, (full, double, single, bare) => {
    const value = double ?? single ?? bare;
    if (/^(?:data:|#)/i.test(value)) return full;
    const file = localPath(cssDirectory, value, allowedRoot);
    const mime = mimeTypes[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return 'url("data:' + mime + ';base64,' + fs.readFileSync(file).toString('base64') + '")';
  });
}

function buildStandaloneHtml(sourceHtml, directory) {
  let html = sourceHtml;
  const embedded = [];
  html = html.replace(/<link\b([^>]*)>/gi, (full, attributes) => {
    const rel = attribute(attributes, 'rel');
    if (!rel || !rel.toLowerCase().split(/\s+/).includes('stylesheet')) {
      if (/fonts\.(?:googleapis|gstatic)\.com/i.test(full)) throw new Error('External font dependency remains in HTML.');
      return full;
    }
    const href = attribute(attributes, 'href');
    const file = localPath(directory, href, directory);
    const css = inlineCss(fs.readFileSync(file, 'utf8'), path.dirname(file), directory);
    embedded.push(href);
    return '<style>\n' + css.replace(/<\/style/gi, '<\\/style') + '\n</style>';
  });
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi, (full, attributes, body) => {
    const src = attribute(attributes, 'src');
    if (!src) return full;
    if (body.trim()) throw new Error('External script contains an unexpected inline body: ' + src);
    const file = localPath(directory, src, directory);
    let code = fs.readFileSync(file, 'utf8');
    if (src.split(/[?#]/, 1)[0] === 'audio-manifest.js') {
      const sandbox = { window: {} };
      new vm.Script(code, { filename: 'audio-manifest.js' }).runInNewContext(sandbox, { timeout: 1000 });
      const manifest = JSON.parse(JSON.stringify(sandbox.window.Bus108AudioManifest));
      for (const [key, entry] of Object.entries(manifest.effects || {})) if (typeof entry === 'string') manifest.effects[key] = { src: entry };
      const mimeTypes = { '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg' };
      for (const items of [manifest.stops || [], manifest.advertisements || [], manifest.notices || [], Object.values(manifest.effects || {})]) {
        for (const item of items) {
          if (!item || !item.src) continue;
          if (String(item.src).startsWith('data:audio/')) continue;
          const audio = localPath(directory, item.src, directory);
          const mime = mimeTypes[path.extname(audio).toLowerCase()];
          if (!mime) throw new Error('Unsupported local audio type: ' + item.src);
          const bytes = fs.readFileSync(audio);
          if (!bytes.length) throw new Error('Empty audio asset: ' + item.src);
          item.src = 'data:' + mime + ';base64,' + bytes.toString('base64');
        }
      }
      code = 'window.Bus108AudioManifest = ' + JSON.stringify(manifest) + ';';
    }
    code = code.replace(/^\s*\/\/[#@]\s*sourceMappingURL=.*$/gm, '');
    // HTML parses a closing script tag even inside a JS string/comment. Keep
    // the JavaScript value while preventing the HTML parser from ending early.
    code = code.replace(/<\/script/gi, '<\\/script');
    const attributesWithoutSrc = attributes.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i, '').trim();
    embedded.push(src);
    return '<script' + (attributesWithoutSrc ? ' ' + attributesWithoutSrc : '') + '>\n' + code + '\n</script>';
  });
  if (/<script\b[^>]*\bsrc\s*=/i.test(html)) throw new Error('An external script dependency remains.');
  if (/fonts\.(?:googleapis|gstatic)\.com/i.test(html)) throw new Error('An external font dependency remains.');
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (attribute(match[1], 'type') === 'module') throw new Error('Standalone release currently expects classic scripts.');
    new vm.Script(match[2], { filename: 'bus108-PS1.html:inline-script' });
  }
  return { html, embedded };
}

function main() {
  const htmlPath = path.join(dist, 'index.html');
  const readme = path.join(project, 'README.txt');
  const required = ['index.html', 'style.css', 'events.css', 'vendor/three-r128.min.js', 'vendor/THREE-LICENSE.txt', 'bus.js', 'world.js', 'world-geographic.js', 'urban-traffic.js', 'roadworks.js', 'urban-frontage.js', 'people-model.js', 'cabin-passengers.js', 'street-pedestrians.js', 'boarding-passengers.js', 'geographic-data.js', 'traffic-signals.js', 'route-selection.js', 'route-ride.js', 'route-panel.js', 'vader.js', 'cabin-sounds.js', 'generated-sounds.js', 'events.js', 'audio-manifest.js', 'announcements.js', 'main.js'];
  for (const file of required) localPath(dist, file, dist);
  if (!fs.existsSync(readme)) throw new Error('Missing README: ' + readme);
  const result = buildStandaloneHtml(fs.readFileSync(htmlPath, 'utf8'), dist);
  const license = fs.readFileSync(path.join(dist, 'vendor/THREE-LICENSE.txt'), 'utf8');
  result.html = result.html.replace(/<\/head\s*>/i, '<!-- Bundled Three.js license:\n' + license.replace(/-->/g, '-- >') + '\n-->\n</head>');
  fs.mkdirSync(outputs, { recursive: true });
  const singlePath = path.join(outputs, 'bus108-PS1.html');
  const zipPath = path.join(outputs, 'bus108-PS1-source.zip');
  const guidePath = path.join(outputs, '108번-사용안내.txt');
  fs.writeFileSync(singlePath, result.html);
  fs.copyFileSync(readme, guidePath);
  const python = [
    'from pathlib import Path',
    'import sys, zipfile',
    'source, readme, output = map(Path, sys.argv[1:])',
    'blocked = {".git", ".openai", ".codex", "node_modules", "__pycache__"}',
    'with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:',
    '    archive.write(readme, "bus108-PS1/README.txt")',
    '    followup = readme.with_name("FOLLOW-UP.md")',
    '    if followup.is_file(): archive.write(followup, "bus108-PS1/FOLLOW-UP.md")',
    '    for file in sorted(source.rglob("*")):',
    '        relative = file.relative_to(source)',
    '        if any(part in blocked or part.startswith(".env") or "credential" in part.lower() for part in relative.parts): continue',
    '        if file.is_symlink(): raise ValueError("Symlink in release: " + str(relative))',
    '        if file.is_file(): archive.write(file, "bus108-PS1/" + relative.as_posix())',
    'print("Source ZIP created")'
  ].join('\n');
  execFileSync('python3', ['-c', python, dist, readme, zipPath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  console.log(JSON.stringify({
    standalone: singlePath,
    bytes: fs.statSync(singlePath).size,
    sourceZip: zipPath,
    zipBytes: fs.statSync(zipPath).size,
    guide: guidePath,
    embedded: result.embedded,
    checks: ['inline JavaScript syntax', 'no external script dependency', 'no external font dependency', 'local CSS assets embedded', 'Three.js MIT license included', 'source ZIP excludes repository and secrets metadata']
  }, null, 2));
}

module.exports = { buildStandaloneHtml, inlineCss, localPath };
if (require.main === module) {
  try { main(); } catch (error) { console.error('108 release failed: ' + error.message); process.exitCode = 1; }
}
