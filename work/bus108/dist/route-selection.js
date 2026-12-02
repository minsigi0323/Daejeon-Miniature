/* Select one actual 108 direction without changing the shared source dataset. */
(function(global){
 'use strict';
 function select(source,search){
  if(!source||!source.route)throw new Error('108번 노선 자료가 없습니다.');
  const directions=source.route.directions||[],query=new URLSearchParams(search||'');
  const direction=directions.find(item=>item.id===query.get('direction'))||directions[0]||source.route;
  const route={...source.route,...direction};
  return {...source,route};
 }
 global.Bus108RouteSelection=Object.freeze({select});
})(window);
