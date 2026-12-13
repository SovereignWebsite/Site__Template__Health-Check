const strokes={
 body:'M14.5 4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM3 7l9 2 9-2M10 9v5l-3 8m7-13v5l3 8',
 moon:'M20 16A9 9 0 0 1 8 4a9 9 0 1 0 12 12ZM18 2v6m-3-3h6',
 activity:'M2 12h5l3-9 4 18 3-9h5',
 food:'M12 8c-8-5-12 2-8 9s6 4 8 4 5 3 8-4 0-12-8-9Zm0-.5Q11 2 18 2q-1 5-6 5ZM9 3l3 5',
 habit:'M3 10a9 9 0 0 1 16-4l2 3M21 4v5h-5M21 14a9 9 0 0 1-16 4l-2-3m5 0H3v5',
 wellbeing:'M12 21C9 17 2 14 2 8a5 5 0 0 1 10-1A5 5 0 0 1 22 8c0 6-7 9-10 13Z',
 holo:'M12 2 2 7l10 5 10-5-10-5ZM2 12l10 5 10-5M2 17l10 5 10-5',
 graph:'M6 5a3 3 0 1 1 0 .01M13 19a3 3 0 1 1 0 .01M17 7a2 2 0 1 1 0 .01M2 15a2 2 0 1 1 0 .01M6 14l3-6m1.5-.5 4.5 9M12 5l5 1.5M6 16l7 3M19 9l-2 7',
 timeline:'M3 4v16h18M6 15l5-6 4 3 6-8',
 planet:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM4 12c-7 7 0 7 9 2 10-5 12-10 5-9',
 arrow:'m9 6 6 6-6 6', down:'m6 9 6 6 6-6', previous:'m15 6-6 6 6 6', close:'M5 5l14 14M5 19 19 5',
 studio:'M4 6h4m4 0h8M4 17h8m4 0h4M8 6a2 2 0 1 1 0 .01M12 17a2 2 0 1 1 0 .01',
 zoom:'M3 12a8 8 0 1 0 0-.01M17 18l5 5M8 12h6m-3-3v6',
 reset:'M3 10a9 9 0 1 1 1 7M3 4v6h6', rotate:'M8 6C-1 7 0 16 12 16s14-8 4-10M8 12l4 4-4 4',
 minus:'M5 12h14',plus:'M5 12h14M12 5v14',focus:'M3 9V3h6m6 0h6v6M3 15v6h6m12-6v6h-6M8 12a4 4 0 1 1 0 .01',
 play:'M7 4v16l13-8Z', pause:'M8 4v16m8-16v16',
 text:'M7 5h15M7 12h15M7 19h15M2 5h.1M2 12h.1M2 19h.1',
 compare:'M4 20V4h6v16zm10 0V8h6v12z',
 help:'M2 12a10 10 0 1 0 0-.01M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2M12 17h.01',
 expand:'M3 10V3h7M14 3h7v7M3 14v7h7m4 0h7v-7',
 edit:'M3 21l5-1L21 7l-4-4L4 16l-1 5ZM14 6l4 4',
 vr:'M2 7q0-2 2-2h16q2 0 2 2v10q0 2-2 2h-4l-4-4-4 4H4q-2 0-2-2ZM5 11a2 2 0 1 1 0 .01m10 0a2 2 0 1 1 0 .01',
 check:'m4 12 5 5L20 6',pin:'M6 3h12l-2 4 3 7H5l3-7zM12 14v8'
}
export function icon(name){
 return '<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="'+strokes[name]+'"/></svg>'
}
export const mark='<svg aria-hidden="true" width="38" height="38" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.65">'+[0,55,110].map(a=>'<ellipse cx="20" cy="20" rx="9" ry="18" transform="rotate('+a+' 20 20)"/>').join('')+'<circle cx="20" cy="20" r="3" fill="currentColor"/></svg>'
