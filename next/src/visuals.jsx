import React from 'react';

// Shared line icons for navigation and chart controls.
const paths={
  sun:'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4',
  moon:'M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z',
  sidebar:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M9 4v16',
  search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16 16l5 5',
  wave:'M2 10v4m4-8v12M10 3v18m4-14v10m4-12v14m4-9v4',
  home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  guide:'M4 4h16v16H4zM10 8l6 4-6 4z',
  practice:'M4 4h16v16H4zM10 8l6 4-6 4z',
  check:'M4 12l5 5L20 6',
  configure:'M3 7h6m4 0h8M3 17h10m4 0h4M9 5h4v4H9zm4 10h4v4h-4z',
  progress:'M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0M10 8l6 4-6 4z',
  results:'M4 3v17h17M9 15v-4m5 4V6m5 9V9',
  history:'M3 10a9 9 0 1 1 1 7M3 4v6h6m3-3v6l4 2',
  benchmark:'M4 6h4v12H4zm6-3h4v15h-4zm6 6h4v9h-4zM3 21h18',
  materials:'M2 6a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z',
  corpus:'M5 3h10l4 4v14H5zm9 0v5h5M9 12h6m-6 4h5',
  tts:'M3 9h4l5-5v16l-5-5H3zm13-1a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  channel:'M2 12h4l3-8 5 16 3-8h5',
  denoise:'M3 9v6m4-9v12m4-15v18m4-11v4m4-8v12m3-8v4M3 3l18 18',
  evaluate:'M3 18a10 10 0 1 1 18 0H3zm9-4 5-6M6 12h1m5-7v1',
  voice:'M9 5a3 3 0 1 1 6 0 3 3 0 1 1-6 0M2 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0m14 0a3 3 0 1 1 6 0 3 3 0 1 1-6 0M10 8l-4 7m8-7 4 7M8 18h8',
  capture:'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zm-4 6a7 7 0 0 0 14 0m-7 7v3m-4 0h8',
  demo:'M3 5h18v13H3zm6 16h6m-5-13 5 3.5-5 3.5z',
  cube:'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
  plus:'M4 12h16M12 4v16',next:'M9 5l7 7-7 7',reset:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  left:'M8 4 3 9l5 5M3 9h12a6 6 0 0 1 0 12',right:'M16 4l5 5-5 5m5-5H9a6 6 0 0 0 0 12',
  layers:'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
  workflow:'M3 3h7v7H3zm11 11h7v7h-7zM14 6h4v4M6 14v4h4',
  mouse:'M5 9a7 7 0 0 1 14 0v6a7 7 0 0 1-14 0zm7-2v4',
};
export function Glyph({name,size=18}){
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}

export function studioTheme(theme){
  // One warm canvas across the navigation, data views and audio tools.
  const paper=theme.name==='neutral'?{
    '--desk-selected':'rgb(233 230 225)','--tint':'rgb(239 236 231)','--quiet':'rgb(245 243 239)',
    '--studio-base':'rgb(252 251 249)','--rail':'rgb(246 244 241)',
    '--color-background-card':'rgb(252 251 249)','--color-background-body':'rgb(252 251 249)',
    '--color-background-surface':'rgb(252 251 249)','--color-background-muted':'rgb(243 241 237)',
    '--color-accent':'rgb(47 46 43)','--color-on-accent':'rgb(255 254 252)',
    '--color-accent-muted':'rgb(235 232 227)','--color-icon-accent':'rgb(69 64 59)',
    '--color-text-accent':'rgb(132 68 41)','--color-icon-primary':'rgb(55 53 49)',
    '--color-text-primary':'rgb(47 46 43)','--color-text-secondary':'rgb(110 106 99)',
    '--color-icon-secondary':'rgb(103 99 94)','--color-border':'rgb(232 229 224)',
    '--color-border-emphasized':'rgb(214 211 205)',
    '--positive':'rgb(47 108 86)','--negative':'rgb(164 71 43)',
    '--rise':'rgb(92 138 118)','--drop':'rgb(196 107 73)',
    '--plot-base':'rgb(247 245 241)','--plot-light':'rgb(251 250 247)',
    '--plot-line':'rgb(143 134 120)','--plot-ink':'rgb(103 95 85)',
    '--plot-focus':'rgb(48 45 41)','--dot-edge':'white',
    '--series-0':'rgb(180 85 48)','--series-1':'rgb(43 122 109)',
    '--series-2':'rgb(183 128 30)','--series-3':'rgb(134 100 155)',
    '--series-4':'rgb(184 70 116)','--series-5':'rgb(106 121 38)',
    '--series-6':'rgb(60 101 139)','--series-7':'rgb(130 94 56)',
  }:{};
  const palette={
    '--park':'rgb(78 183 115)','--office':'rgb(89 159 225)','--cafe':'rgb(198 139 81)',
    '--canteen':'rgb(240 171 56)','--street':'rgb(231 104 92)','--metro':'rgb(160 122 228)',
    '--minimax':'rgb(237 94 77)','--openai':'rgb(40 173 142)','--custom':'rgb(146 125 223)', 
    '--positive':'light-dark(rgb(10 127 101),rgb(91 224 188))',
    '--negative':'light-dark(rgb(183 63 31),rgb(254 165 133))',
    '--rise':'rgb(31 174 143)','--drop':'rgb(245 117 79)',
    '--plot-base':'rgb(12 22 45)','--plot-light':'rgb(30 53 88)','--plot-line':'rgb(148 184 233)',
    '--plot-ink':'rgb(205 222 248)','--plot-focus':'white',
    '--series-0':'rgb(57 177 255)','--series-1':'rgb(42 220 184)',
    '--series-2':'rgb(255 172 76)','--series-3':'rgb(182 139 255)',
    '--series-4':'rgb(255 114 153)','--series-5':'rgb(223 229 87)',
    '--series-6':'rgb(102 227 255)','--series-7':'rgb(255 123 96)',
    ...paper,
  };
  return {...theme,tokens:{...theme.tokens,...palette},palette};
}
