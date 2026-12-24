const paths = {
  search:'M20.5 20.5l-5-5M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  pin:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  route:'M5 18h11a3 3 0 1 0 0-6H8a3 3 0 0 1 0-6h11m-3-3 3 3-3 3M7 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  more:'M4.5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2Zm7.5 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2Zm7.5 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2Z',
  play:'M6 4.8c0-1 1-1.4 1.9-.9L20 11c.9.5.9 1.5 0 2L7.9 20.1C7 20.6 6 20.2 6 19.2Z',
  pause:'M8 5v14m8-14v14',
  arrow:'M12 21V3M4.5 10.5 12 3l7.5 7.5',
  door:'M5 20V4h12v16M3 20h18M6 4l8-1v18l-8-1m5-8h.3',
  orbit:'m2 8 10-5 10 5-10 5L2 8Zm0 4 10 5 10-5M2 16l10 5 10-5',
  walk:'M14 3.8a1.65 1.65 0 1 1-3.3 0 1.65 1.65 0 1 1 3.3 0ZM5 12l1.6-3.2 5.5-1.7 3.1 4 3.8.7M12 7.2 10 14l4.9 2.3 1 5.2M10 14l-1.3 4.3-4.2 2.5',
  bike:'M9 16a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 1 1 7.4 0Zm13.4 0a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 1 1 7.4 0Zm-17.1 0L9 9h7l-4.2 7H5.3ZM12 16 7.8 6.5H5.6M18.7 16 15 4h3.6',
  fly:'m3 10 18-7-7 18-3.2-7.8Z M11 13 21 3',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.3 1.3M17.7 17.7 19 19M19 5l-1.3 1.3M6.3 17.7 5 19',
  moon:'M21 14a9 9 0 1 1-11-11A8 8 0 0 0 21 14Z',
  rain:'M5 15a4 4 0 0 1 0-8 6 6 0 0 1 11.7-1 4.5 4.5 0 0 1 2 8.8M9 13l-2 5m7-5-3 8m7-5-2 5',
  snow:'M12 2v20m-3-17 3 3 3-3M9 19l3-3 3 3M3.3 7l17.4 10M3.3 17 20.7 7M3 10l4-1-1-4m12 14-1-4 4-1m-18 0 4 1-1 4M18 5l-1 4 4 1',
  close:'M6 6l12 12M18 6 6 18',
  sound:'M11 4 6 9H3v6h3l5 5ZM15 9a4 4 0 0 1 0 6M18 5a9 9 0 0 1 0 14',
  full:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  camera:'M3 8a1 1 0 0 1 1-1h4l1.8-3h4.4L16 7h4a1 1 0 0 1 1 1v11H3ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  box:'m3 7 9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10',
  expand:'m2 6 6-3 8 3 6-3v15l-6 3-8-3-6 3ZM8 3v15m8-12v15',
  building:'M3 21h18M5 21V4h10v17m0-11h4v11M8 8h1m2 0h1m-4 4h1m2 0h1m-3 9v-5h2v5',
  tree:'M12 2 5 11h3l-4 6h16l-4-6h3ZM12 17v5',
};
export function drawIcon(el,name) {
  if(el.dataset.drawn===name) return;
  el.dataset.drawn=name;
  const shape=name==='compass'?
    '<path fill="#942568" stroke="none" d="M12 0 19 14 12 11 5 14Z"/><path fill="#928a97" stroke="none" d="M12 24 5 14 12 11 19 14Z"/>':
    '<path d="'+(paths[name]||paths.pin)+'"/>';
  el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shape+'</svg>';
}
export function initIcons(){
  document.querySelectorAll('i[data-icon]').forEach(el=>drawIcon(el,el.dataset.icon));
}
