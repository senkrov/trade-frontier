/**
 * Crisp inline SVG icon set for Trade Frontier v2 HUD, Side Inspector, Build Drawer & Exchange.
 * Hand-authored 24×24 glyphs in the woodland palette (zero external assets, offline-safe).
 */
import { ITEM_DEFINITIONS, type SeedItemId, type StorableItemId } from '../core';
import { buildingTierForLevel } from '../render/assetRegistry';

export type IconName =
  | 'wood'
  | 'stone'
  | 'wheat'
  | 'flour'
  | 'feed'
  | 'carrot'
  | 'corn'
  | 'potato'
  | 'cabbage'
  | 'pumpkin'
  | 'food'
  | 'wool'
  | 'lumber'
  | 'cutstone'
  | 'crown'
  | 'bag'
  | 'cart'
  | 'seed'
  | 'fish'
  | 'chicken'
  | 'cow'
  | 'pig'
  | 'windmill'
  | 'smokehouse'
  | 'dairy'
  | 'loom'
  | 'egg'
  | 'milk'
  | 'meat'
  | 'cheese'
  | 'cloth'
  | 'crate'
  | 'villager'
  | 'sun'
  | 'moon'
  | 'gear'
  | 'hammer'
  | 'close'
  | 'upgrade'
  | 'move'
  | 'trash'
  | 'clock'
  | 'axe'
  | 'shovel'
  | 'collect'
  | 'house'
  | 'farm'
  | 'camp'
  | 'quarry'
  | 'stockpile'
  | 'hearth'
  | 'townhall'
  | 'sheep'
  | 'sawmill'
  | 'mason'
  | 'path'
  | 'fence'
  | 'gate'
  | 'wall'
  | 'torch'
  | 'lamp'
  | 'hedge'
  | 'bench'
  | 'tree'
  | 'pond'
  | 'water'
  | 'well'
  | 'cliff'
  | 'lock'
  | 'check'
  | 'rotate'
  | 'minus'
  | 'plus'
  | 'exchange'
  | 'friends'
  | 'pin'
  | 'hungry'
  | 'eye'
  | 'eyeOff'
  | 'logout'
  | 'wifi'
  | 'sound'
  | 'music'
  | 'feedback'
  | 'camera'
  | 'upload'
  | 'bolt'
  | 'devtools'
  | 'arrowLeft';

const PATHS: Readonly<Record<IconName, string>> = {
  wood: `
    <rect x="3" y="12.5" width="18" height="6" rx="3" fill="#9c623d" stroke="#3b2417" stroke-width="1.4"/>
    <rect x="5" y="6" width="16" height="6" rx="3" fill="#b5764a" stroke="#3b2417" stroke-width="1.4"/>
    <circle cx="6" cy="15.5" r="2.1" fill="#e6c08a" stroke="#3b2417" stroke-width="1.1"/>
    <circle cx="8" cy="9" r="2.1" fill="#f0cf9a" stroke="#3b2417" stroke-width="1.1"/>
    <path d="M6 14.7v1.6M8 8.2v1.6" stroke="#8a5a34" stroke-width="0.9"/>`,
  stone: `
    <path d="M3.5 17.5 6 9.5l5-3.5 6.5 2 3 6.5-2.5 4.5H6z" fill="#9aa6ae" stroke="#2c3438" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M6 9.5l5.5 3 6-4.5M11.5 12.5l-1 7" stroke="#6d7a82" stroke-width="1.1" fill="none"/>
    <path d="M7.5 10.5l3-2" stroke="#d3dbe0" stroke-width="1.2" stroke-linecap="round"/>`,
  wheat: `
    <path d="M12 21V8" stroke="#8a6a2a" stroke-width="1.6" stroke-linecap="round"/>
    <g fill="#f0c95a" stroke="#6b4e18" stroke-width="1">
      <ellipse cx="12" cy="5.2" rx="1.7" ry="2.6"/>
      <ellipse cx="9.4" cy="9" rx="1.6" ry="2.5" transform="rotate(-32 9.4 9)"/>
      <ellipse cx="14.6" cy="9" rx="1.6" ry="2.5" transform="rotate(32 14.6 9)"/>
      <ellipse cx="9.4" cy="13.2" rx="1.6" ry="2.5" transform="rotate(-32 9.4 13.2)"/>
      <ellipse cx="14.6" cy="13.2" rx="1.6" ry="2.5" transform="rotate(32 14.6 13.2)"/>
    </g>`,
  flour: `
    <path d="M8.5 6.8 7 3.8h10l-1.5 3z" fill="#efe4c8" stroke="#5a4528" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M6.4 9.2c0-1.6 2.3-2.6 5.6-2.6s5.6 1 5.6 2.6l1.2 8a3 3 0 0 1-3 3.4H8.2a3 3 0 0 1-3-3.4z" fill="#f7f1e1" stroke="#5a4528" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M8.2 7.2h7.6" stroke="#b57a3b" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M12 11.2v5.4M10.4 13.2l1.6-1.4 1.6 1.4M10.4 15.6l1.6-1.4 1.6 1.4" stroke="#c89a45" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  feed: `
    <polygon points="3.5,10 13.5,6.5 20.5,9.5 10.5,13" fill="#e9c458" stroke="#5c3e12" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="3.5,10 10.5,13 10.5,19 3.5,16" fill="#c79534" stroke="#5c3e12" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="10.5,13 20.5,9.5 20.5,15.5 10.5,19" fill="#d9aa42" stroke="#5c3e12" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M7.2 8.7l7 3v6M10.8 7.5l7 3v6" stroke="#7d4a1a" stroke-width="1.5" fill="none"/>
    <path d="M5.5 12.2l1.6.7M14.5 14l2.4-.9" stroke="#f6df8c" stroke-width="1.1" stroke-linecap="round"/>`,
  carrot: `
    <path d="M15.2 8.5c1.5-1.5 3.6-2 5.1-1.3-.8 1.5-1.9 2.5-3.4 2.9M14.5 7.8c-.4-1.8.4-3.7 1.8-4.8.7 1.6.6 3.2-.2 4.6" fill="#63b548" stroke="#224c1a" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M16.2 8.6c1.2 1.2.9 3.1-.5 4.7L8.2 19.6c-1.2 1-2.8.8-3.4-.1-.6-.8-.4-2.2.7-3.3l6.4-7.4c1.5-1.4 3.1-1.4 4.3-.2z" fill="#ee7f2d" stroke="#5c280c" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M12.8 10.6l2 1.6M10.2 13.4l1.8 1.5M7.8 16l1.4 1.2" stroke="#b94e16" stroke-width="1.2" stroke-linecap="round"/>`,
  corn: `
    <ellipse cx="12" cy="11.2" rx="4.2" ry="7.4" fill="#f3c944" stroke="#6c4b0e" stroke-width="1.35"/>
    <path d="M10.2 5.4v10.8M13.8 5.4v10.8M8.3 9h7.4M8.2 12.4h7.6" stroke="#c8921c" stroke-width="1"/>
    <path d="M12 20.5c-4.5-.6-7.4-4-7.2-8.8 2.4 1.2 4.6 3.8 6.4 7.6" fill="#5da649" stroke="#1f481a" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M12 20.5c4.5-.6 7.4-4 7.2-8.8-2.4 1.2-4.6 3.8-6.4 7.6" fill="#74bd55" stroke="#1f481a" stroke-width="1.3" stroke-linejoin="round"/>`,
  potato: `
    <ellipse cx="9.6" cy="13.2" rx="6" ry="4.6" transform="rotate(-18 9.6 13.2)" fill="#b98752" stroke="#472d16" stroke-width="1.4"/>
    <ellipse cx="15.2" cy="14.6" rx="5.2" ry="4.1" transform="rotate(14 15.2 14.6)" fill="#cf9c64" stroke="#472d16" stroke-width="1.4"/>
    <circle cx="8" cy="12" r="0.85" fill="#6b4420"/>
    <circle cx="11.2" cy="14.2" r="0.75" fill="#6b4420"/>
    <circle cx="15.4" cy="13.2" r="0.85" fill="#6b4420"/>
    <circle cx="17.2" cy="15.4" r="0.75" fill="#6b4420"/>`,
  cabbage: `
    <circle cx="12" cy="12.5" r="7.8" fill="#5ca84c" stroke="#1e451a" stroke-width="1.4"/>
    <path d="M7.5 16.8c-1.8-2.6-1.5-6.6 1-9.2 1.8-1.8 4.4-2.4 6.7-1.6" fill="#79c45f" stroke="#224e1e" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M16.5 16.8c1.6-2.4 1.4-6-1-8.4-1.8-1.8-4.5-2-6.6-.8" fill="#8fd672" stroke="#224e1e" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M12 19.8c0-3.2.2-6.2 1.8-8.6M12 15.6c-1.8-.8-3.1-2-3.8-3.5" stroke="#d9f2b8" stroke-width="1.2" stroke-linecap="round" fill="none"/>`,
  pumpkin: `
    <path d="M12 7c.2-1.8 1.2-3 2.7-3.4" fill="none" stroke="#4a7c2c" stroke-width="2.1" stroke-linecap="round"/>
    <ellipse cx="7.4" cy="13.6" rx="4.1" ry="6" fill="#d96b1f" stroke="#5a2408" stroke-width="1.35"/>
    <ellipse cx="16.6" cy="13.6" rx="4.1" ry="6" fill="#d96b1f" stroke="#5a2408" stroke-width="1.35"/>
    <ellipse cx="12" cy="13.6" rx="4.5" ry="6.4" fill="#ee8329" stroke="#5a2408" stroke-width="1.4"/>
    <path d="M12 7.5v12.2" stroke="#b84e12" stroke-width="1.1"/>`,
  food: `
    <path d="M3.5 14c0-4.4 3.8-7.5 8.5-7.5s8.5 3.1 8.5 7.5v2.5c0 1.1-.9 2-2 2h-13c-1.1 0-2-.9-2-2z" fill="#d9944f" stroke="#4a2a12" stroke-width="1.4"/>
    <path d="M8 9.5l1.2 3M12 8.6v3.2M16 9.5l-1.2 3" stroke="#f6d39a" stroke-width="1.5" stroke-linecap="round"/>`,
  wool: `
    <path d="M7.5 18.5h9.5a4 4 0 0 0 .8-7.9 4.7 4.7 0 0 0-8.6-2.4A4.2 4.2 0 0 0 5 12.2a3.7 3.7 0 0 0 2.5 6.3z" fill="#f4efe2" stroke="#4a4035" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M9.5 12.5c1-1.3 3-1.3 4 0M11.5 15.8c1-1 2.5-1 3.5 0" stroke="#c5bba8" stroke-width="1.3" stroke-linecap="round" fill="none"/>`,
  lumber: `
    <polygon points="3,14 15,8 21,11 9,17" fill="#e8ba6b" stroke="#4a2e14" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="3,14 9,17 9,20 3,17" fill="#c28742" stroke="#4a2e14" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="9,17 21,11 21,14 9,20" fill="#d89e52" stroke="#4a2e14" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="3,10 15,4 21,7 9,13" fill="#f3cc82" stroke="#4a2e14" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="3,10 9,13 9,15 3,12" fill="#c98e46" stroke="#4a2e14" stroke-width="1.2" stroke-linejoin="round"/>`,
  cutstone: `
    <polygon points="4,13 12,8.5 20,13 12,17.5" fill="#dfe6ea" stroke="#2c3840" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="4,13 12,17.5 12,21 4,16.5" fill="#9fb0ba" stroke="#2c3438" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="12,17.5 20,13 20,16.5 12,21" fill="#bcc8cf" stroke="#2c3840" stroke-width="1.3" stroke-linejoin="round"/>
    <polygon points="6.5,8.2 12,5 17.5,8.2 12,11.4" fill="#edf2f5" stroke="#2c3840" stroke-width="1.2" stroke-linejoin="round"/>`,
  crown: `
    <path d="M3.5 17.5 5 8l4.5 4.2L12 6l2.5 6.2L19 8l1.5 9.5z" fill="#f5c84b" stroke="#5c3a0a" stroke-width="1.4" stroke-linejoin="round"/>
    <rect x="4" y="17.5" width="16" height="2.6" rx="1" fill="#d99a2b" stroke="#5c3a0a" stroke-width="1.2"/>`,
  bag: `
    <path d="M8.5 6.5h7l-1.5-2.5h-4z" fill="#c99352" stroke="#452b14" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M6 9.5c0-1.6 2.5-3 6-3s6 1.4 6 3l1.4 7.5a3.2 3.2 0 0 1-3.2 3.5H7.8a3.2 3.2 0 0 1-3.2-3.5z" fill="#d9a562" stroke="#452b14" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M8.5 9.2h7" stroke="#6e431a" stroke-width="1.6" stroke-linecap="round"/>`,
  cart: `
    <path d="M4.5 11.5c0-3.8 2.8-6.3 7.5-6.3s7.5 2.5 7.5 6.3z" fill="#d96548" stroke="#4a1d12" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M9 5.5v6M15 5.5v6" stroke="#f7e8cc" stroke-width="1.7"/>
    <rect x="4" y="11.5" width="16" height="4.8" rx="1" fill="#b5764a" stroke="#3b2417" stroke-width="1.35"/>
    <path d="M2.5 13.8h1.5M20 13.8h1.8" stroke="#6e421d" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="8" cy="18.2" r="2.6" fill="#e6c08a" stroke="#3b2417" stroke-width="1.4"/>
    <circle cx="16" cy="18.2" r="2.6" fill="#e6c08a" stroke="#3b2417" stroke-width="1.4"/>
    <circle cx="8" cy="18.2" r="0.8" fill="#3b2417"/>
    <circle cx="16" cy="18.2" r="0.8" fill="#3b2417"/>`,
  seed: `
    <path d="M12 20c4.5 0 6.8-3.8 6.8-8.2 0-3.4-2.8-6.4-6.8-7.8-4 1.4-6.8 4.4-6.8 7.8C5.2 16.2 7.5 20 12 20z" fill="#7dc256" stroke="#22451c" stroke-width="1.4"/>
    <path d="M12 6v13M12 12l3-2.4M12 15l-3-2.2" stroke="#2b5a23" stroke-width="1.3" stroke-linecap="round"/>`,
  fish: `
    <path d="M4.5 12c2.5-4 7.2-5.5 12-3l3-2.5v11l-3-2.5c-4.8 2.5-9.5 1-12-3z" fill="#6cc5e0" stroke="#184a5e" stroke-width="1.4" stroke-linejoin="round"/>
    <circle cx="8.5" cy="11.2" r="1.1" fill="#184a5e"/>`,
  chicken: `
    <path d="M7 16.5c0-3.5 2.5-6 6-6h2.2l1.8-2.8c.8 1.2 1.5 2.6 1.5 4.3 0 3.2-2.2 5.5-5.5 5.5H8.5z" fill="#f7eed9" stroke="#4a3520" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M16 7.5c.8-1.4 2.2-1.4 2.6-.2" fill="none" stroke="#d9534f" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M10.5 17.5V20M14 17.5V20" stroke="#d9902b" stroke-width="1.6" stroke-linecap="round"/>`,
  cow: `
    <rect x="5" y="9" width="12.5" height="7.5" rx="3" fill="#f5efe4" stroke="#3b2f26" stroke-width="1.35"/>
    <circle cx="17.5" cy="10.5" r="2.8" fill="#594538" stroke="#2e231c" stroke-width="1.2"/>
    <path d="M9 11.5a2 2 0 1 1 3 1.5M7 16.5V20M11 16.5V20M15 16.5V20" stroke="#3b2f26" stroke-width="1.7" stroke-linecap="round"/>`,
  pig: `
    <ellipse cx="12" cy="13" rx="7" ry="4.8" fill="#f2a7ad" stroke="#662e35" stroke-width="1.35"/>
    <ellipse cx="17.5" cy="13.2" rx="2.3" ry="1.8" fill="#e68992" stroke="#662e35" stroke-width="1.1"/>
    <path d="M8.5 17.2V20M14.5 17.2V20" stroke="#662e35" stroke-width="1.7" stroke-linecap="round"/>`,
  windmill: `
    <path d="M8.5 20 10.2 9h3.6L15.5 20z" fill="#e8d5b2" stroke="#4a3420" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M5 5l14 10M19 5 5 15" stroke="#b5764a" stroke-width="2" stroke-linecap="round"/>
    <circle cx="12" cy="10" r="1.8" fill="#704422"/>`,
  smokehouse: `
    <path d="M5 11.5 12 5.5l7 6V20H5z" fill="#8f6347" stroke="#3a2315" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M12 19.5c-1.5 0-2.2-1.1-1.6-2.4.4-.9 1.1-1.5 1.6-2.7.5 1.2 1.2 1.8 1.6 2.7.6 1.3-.1 2.4-1.6 2.4z" fill="#ff9e3d"/>`,
  dairy: `
    <path d="M8 6h8l-1 3.5 1.5 9.5a1.5 1.5 0 0 1-1.5 1.5H9a1.5 1.5 0 0 1-1.5-1.5L9 9.5z" fill="#f4f1e6" stroke="#3d4952" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M7.5 6h9" stroke="#6d8191" stroke-width="2" stroke-linecap="round"/>`,
  loom: `
    <rect x="5" y="5" width="14" height="15" rx="1" fill="none" stroke="#8a5a34" stroke-width="2"/>
    <path d="M7 9h10M7 12.5h10M7 16h10" stroke="#d46b5c" stroke-width="1.8"/>`,
  egg: `
    <path d="M12 4.5c3.4 0 6 4.8 6 9.2 0 3.3-2.6 5.8-6 5.8s-6-2.5-6-5.8c0-4.4 2.6-9.2 6-9.2z" fill="#f7edd6" stroke="#634b2b" stroke-width="1.4"/>`,
  milk: `
    <path d="M8.5 5h7l-.8 3.5 1.8 9.5a1.5 1.5 0 0 1-1.5 1.5H9a1.5 1.5 0 0 1-1.5-1.5l1.8-9.5z" fill="#f7f7f2" stroke="#3c4c57" stroke-width="1.4"/>`,
  meat: `
    <path d="M6.5 16.5c-2-2.2-1.8-6 .8-8.5 2.7-2.6 6.8-2.6 9.3-.2 2.4 2.3 2.1 6.3-.8 8.8-2.7 2.4-6.9 2.4-9.3-.1z" fill="#c95b49" stroke="#4f1c14" stroke-width="1.4"/>
    <circle cx="13.5" cy="11.5" r="2.1" fill="#f7ecd8" stroke="#6e3a2c" stroke-width="1"/>`,
  cheese: `
    <path d="M4 16.5 14 6.5l6 4.5v7.5H4z" fill="#f5ca4c" stroke="#6e4b0e" stroke-width="1.4" stroke-linejoin="round"/>
    <circle cx="11" cy="14" r="1.4" fill="#d99a1e"/><circle cx="15.5" cy="15.5" r="1.1" fill="#d99a1e"/>`,
  cloth: `
    <rect x="4.5" y="7" width="15" height="10.5" rx="2.5" fill="#6b8eb8" stroke="#22364f" stroke-width="1.4"/>
    <ellipse cx="7" cy="12.2" rx="1.6" ry="3.8" fill="#a8c3e0" stroke="#22364f" stroke-width="1.1"/>`,
  crate: `
    <rect x="4.5" y="5.5" width="15" height="13.5" rx="1.2" fill="#c78b4e" stroke="#472a12" stroke-width="1.4"/>
    <path d="M4.5 10h15M4.5 14.5h15M10 5.5v13.5M14 5.5v13.5" stroke="#6e421d" stroke-width="1.1"/>`,
  villager: `
    <circle cx="12" cy="7" r="3.4" fill="#e3b98f" stroke="#3b2a1e" stroke-width="1.3"/>
    <path d="M5.5 20.5c.4-4.6 3.1-7.2 6.5-7.2s6.1 2.6 6.5 7.2z" fill="#5f8fb8" stroke="#1f3346" stroke-width="1.3" stroke-linejoin="round"/>`,
  sun: `
    <circle cx="12" cy="12" r="4.4" fill="#ffd66b" stroke="#7a5310" stroke-width="1.3"/>
    <g stroke="#ffd66b" stroke-width="1.8" stroke-linecap="round">
      <path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7 7 17M17 7l1.7-1.7"/>
    </g>`,
  moon: `<path d="M15.5 3.5a8.6 8.6 0 1 0 5 13.6 7 7 0 0 1-5-13.6z" fill="#cfe0f2" stroke="#33465c" stroke-width="1.3"/>`,
  gear: `
    <path d="M10.3 2.8h3.4l.5 2.4 1.9.8 2-1.4 2.4 2.4-1.4 2 .8 1.9 2.4.5v3.4l-2.4.5-.8 1.9 1.4 2-2.4 2.4-2-1.4-1.9.8-.5 2.4h-3.4l-.5-2.4-1.9-.8-2 1.4-2.4-2.4 1.4-2-.8-1.9-2.4-.5v-3.4l2.4-.5.8-1.9-1.4-2 2.4-2.4 2 1.4 1.9-.8z" fill="#cdbb95" stroke="#3a3020" stroke-width="1.2" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="3.2" fill="#24332d" stroke="#3a3020" stroke-width="1.2"/>`,
  hammer: `
    <path d="M13.5 9.5 5 18a1.8 1.8 0 0 0 2.5 2.5l8.5-8.5" fill="#a56c3f" stroke="#3b2417" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M11 6.5l3.5-3.5 6.5 6.5-3.5 3.5z" fill="#aeb8be" stroke="#2c3438" stroke-width="1.3" stroke-linejoin="round"/>`,
  close: `<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,
  upgrade: `
    <path d="M12 3.5 4.5 11h4.5v6.5h6V11h4.5z" fill="#7fd36a" stroke="#1f4a1a" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M9 20.5h6" stroke="#7fd36a" stroke-width="2" stroke-linecap="round"/>`,
  move: `
    <path d="M12 3v18M3 12h18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <path d="M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  trash: `
    <path d="M5 7h14l-1.2 12.5a1.8 1.8 0 0 1-1.8 1.5H8a1.8 1.8 0 0 1-1.8-1.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M3.5 7h17M9.5 7V4.5h5V7M10 11v6M14 11v6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  clock: `
    <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <path d="M12 7v5.2l3.4 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  axe: `
    <path d="M7 21 16 6" stroke="#8a5a34" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M13.2 4.2c2.8-1.4 6.1-.5 7.6 2.2l-5.2 3.1z" fill="#c7d0d5" stroke="#2c3438" stroke-width="1.3" stroke-linejoin="round"/>`,
  shovel: `
    <path d="M6.5 20.5 15 9" stroke="#8a5a34" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M13.8 7.4 17 3.5l3.5 3.5-3.9 3.2c-1 .8-2.3.6-3-.3-.6-.6-.5-1.8.2-2.5z" fill="#aeb8be" stroke="#2c3438" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M5 19l2 2" stroke="#8a5a34" stroke-width="3" stroke-linecap="round"/>`,
  collect: `
    <path d="M3.5 10h17l-2 9.5a1.6 1.6 0 0 1-1.6 1.3H7.1a1.6 1.6 0 0 1-1.6-1.3z" fill="#c98a4b" stroke="#3b2417" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M7.5 10 10 4.5M16.5 10 14 4.5" stroke="#3b2417" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M7 14h10M7.5 17h9" stroke="#8a5a34" stroke-width="1.1"/>`,
  house: `
    <path d="M4 11.5 12 4.5l8 7" fill="#d9744f" stroke="#4a2414" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M6 10.5V20h12v-9.5" fill="#efdcb8" stroke="#4a3420" stroke-width="1.4" stroke-linejoin="round"/>
    <rect x="10" y="14" width="4" height="6" fill="#8a5a34"/>`,
  farm: `
    <path d="M3 20h18" stroke="#6b4e18" stroke-width="1.6"/>
    <path d="M5 20v-6M9 20v-7M13 20v-6M17 20v-7" stroke="#e2b54c" stroke-width="2" stroke-linecap="round"/>
    <circle cx="17.5" cy="6.5" r="3" fill="#ffd66b" stroke="#7a5310" stroke-width="1.1"/>`,
  camp: `
    <path d="M12 3.5 6.5 12h3l-4 6h13l-4-6h3z" fill="#4c9a4a" stroke="#1d3d1f" stroke-width="1.3" stroke-linejoin="round"/>
    <rect x="11" y="18" width="2" height="3" fill="#8a5a34"/>`,
  quarry: `
    <path d="M3 20 8 9l4 4 3-6 6 13z" fill="#9aa6ae" stroke="#2c3438" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M8 9l1.5 3.5M15 7l1 3" stroke="#d3dbe0" stroke-width="1.1"/>`,
  stockpile: `
    <rect x="3.5" y="10" width="17" height="10" rx="1.2" fill="#b5764a" stroke="#3b2417" stroke-width="1.4"/>
    <path d="M3.5 10 7 5h10l3.5 5M12 10v10M3.5 15h17" stroke="#3b2417" stroke-width="1.3" fill="none" stroke-linejoin="round"/>`,
  hearth: `
    <path d="M5 20V11l7-6 7 6v9z" fill="#c9b79a" stroke="#3a3020" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M9.5 20v-4.5a2.5 2.5 0 0 1 5 0V20" fill="#3a2418"/>
    <path d="M12 19.5c-1.2 0-1.8-.9-1.4-2 .3-.8 1-1.3 1.4-2.3.4 1 1.1 1.5 1.4 2.3.4 1.1-.2 2-1.4 2z" fill="#ffb347"/>`,
  townhall: `
    <path d="M3.5 11 12 4l8.5 7" fill="#3f6fa8" stroke="#16304e" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M5.5 10v10h13V10" fill="#efdcb8" stroke="#4a3420" stroke-width="1.4"/>
    <path d="M12 4V1.8l3 1-3 1" fill="#d9534f" stroke="#5a1a14" stroke-width="0.8"/>
    <rect x="10.2" y="14.5" width="3.6" height="5.5" fill="#8a5a34"/>`,
  sheep: `
    <path d="M7.5 16.5h8.2a3.3 3.3 0 0 0 .8-6.5 4 4 0 0 0-7.5-1.5 3.3 3.3 0 0 0-3 3.3c0 2.5 1.5 4.7 1.5 4.7z" fill="#f4efe2" stroke="#3d352e" stroke-width="1.3"/>
    <circle cx="17.5" cy="11.8" r="2.6" fill="#433a35" stroke="#221c18" stroke-width="1.1"/>
    <path d="M8.5 16.5v3.5M14.5 16.5v3.5" stroke="#433a35" stroke-width="1.8" stroke-linecap="round"/>`,
  sawmill: `
    <circle cx="12" cy="12.5" r="6.8" fill="#c7d0d5" stroke="#2c3438" stroke-width="1.4"/>
    <circle cx="12" cy="12.5" r="2.2" fill="#8a5a34" stroke="#2c3438" stroke-width="1.1"/>
    <path d="M12 3.8v2.2M12 19v2.2M3.3 12.5h2.2M18.5 12.5h2.2M5.8 6.3l1.6 1.6M16.6 17.1l1.6 1.6M18.2 6.3l-1.6 1.6M7.4 17.1l-1.6 1.6" stroke="#4a5860" stroke-width="1.7" stroke-linecap="round"/>`,
  mason: `
    <rect x="4" y="12" width="16" height="8" rx="1" fill="#cfd7dc" stroke="#2c3438" stroke-width="1.4"/>
    <path d="M12 12v8M4 16h16" stroke="#7d8a92" stroke-width="1.1"/>
    <path d="M14.5 4.5 18 8l-5.5 4.5-2.5-2.5z" fill="#9aa6ae" stroke="#2c3438" stroke-width="1.2" stroke-linejoin="round"/>`,
  path: `
    <g fill="#c9b79a" stroke="#4a3e2c" stroke-width="1.1">
      <ellipse cx="7" cy="17" rx="3.4" ry="2.2"/><ellipse cx="13" cy="12.5" rx="3.2" ry="2.1"/><ellipse cx="18" cy="7.5" rx="3" ry="2"/>
    </g>`,
  fence: `
    <path d="M5 21V7l1.5-2L8 7v14M11 21V7l1.5-2L14 7v14M17 21V7l1.5-2L20 7v14" fill="#b5764a" stroke="#3b2417" stroke-width="1.2" stroke-linejoin="round"/>
    <path d="M3 10.5h19M3 16h19" stroke="#8a5a34" stroke-width="2"/>`,
  gate: `
    <path d="M4 21V8a8 8 0 0 1 16 0v13" fill="none" stroke="#9c6b42" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M4 11h5v9H4zM15 11h5v9h-5z" fill="#b5764a" stroke="#3b2417" stroke-width="1.2"/>`,
  wall: `
    <rect x="3" y="7" width="18" height="13" fill="#9aa6ae" stroke="#2c3438" stroke-width="1.4"/>
    <path d="M3 11.5h18M3 16h18M9 7v4.5M15 7v4.5M6 11.5V16M12 11.5V16M18 11.5V16M9 16v4M15 16v4" stroke="#5f6b72" stroke-width="1.1"/>`,
  torch: `
    <path d="M11 11h2l-.6 10h-.8z" fill="#8a5a34" stroke="#3b2417" stroke-width="1.2"/>
    <path d="M12 11c-2.2 0-3.2-1.8-2.5-3.8.6-1.5 1.8-2.5 2.5-4.4.7 1.9 1.9 2.9 2.5 4.4.7 2-.3 3.8-2.5 3.8z" fill="#ff9e3d" stroke="#7a3110" stroke-width="1.2"/>
    <circle cx="12" cy="8.5" r="1.2" fill="#ffe89c"/>`,
  lamp: `
    <path d="M10 21V6.5a2.5 2.5 0 0 1 2.5-2.5H16" fill="none" stroke="#6c7a82" stroke-width="2" stroke-linecap="round"/>
    <path d="M7 21h6" stroke="#6c7a82" stroke-width="2" stroke-linecap="round"/>
    <path d="M14 7h4l-.6 5h-2.8z" fill="#ffe082" stroke="#5a4114" stroke-width="1.2"/>
    <path d="M13 7h6l-3-2z" fill="#c99c4a" stroke="#4a3512" stroke-width="1"/>`,
  hedge: `
    <rect x="3.5" y="7.5" width="17" height="12" rx="3" fill="#469141" stroke="#1d3d1f" stroke-width="1.4"/>
    <path d="M5 10.5h14" stroke="#75c758" stroke-width="2" stroke-linecap="round"/>
    <circle cx="8" cy="14" r="1.2" fill="#ffd66b"/>
    <circle cx="16" cy="13" r="1.2" fill="#ffd66b"/>`,
  bench: `
    <rect x="4" y="8" width="16" height="4.5" rx="1" fill="#b5764a" stroke="#3b2417" stroke-width="1.3"/>
    <rect x="3" y="13.5" width="18" height="3" rx="1" fill="#c98a52" stroke="#3b2417" stroke-width="1.3"/>
    <path d="M6 16.5V20M18 16.5V20M6 12.5v1M18 12.5v1" stroke="#3b2417" stroke-width="1.8" stroke-linecap="round"/>`,
  tree: `
    <path d="M12 21v-6" stroke="#8a5a34" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="12" cy="9.5" r="6.5" fill="#5fae4b" stroke="#1d3d1f" stroke-width="1.4"/>
    <circle cx="9.5" cy="8" r="2.2" fill="#92d44e"/>`,
  pond: `
    <ellipse cx="12" cy="14" rx="9" ry="5.5" fill="#46b2c8" stroke="#164f63" stroke-width="1.4"/>
    <path d="M7 13.5c1.5-1 3-1 4.5 0M12.5 15.5c1.5-1 3-1 4.5 0" stroke="#d8f6ff" stroke-width="1.3" stroke-linecap="round" fill="none"/>`,
  water: `
    <path d="M12 3.2C9.2 7.2 5.6 11.1 5.6 15a6.4 6.4 0 0 0 12.8 0c0-3.9-3.6-7.8-6.4-11.8z" fill="#4ec3e0" stroke="#174a62" stroke-width="1.45" stroke-linejoin="round"/>
    <path d="M9.1 14.3c0 2 1.3 3.4 3.1 3.7" stroke="#d8f7ff" stroke-width="1.5" stroke-linecap="round" fill="none"/>`,
  well: `
    <path d="M4.5 9.5 12 4l7.5 5.5z" fill="#b5764a" stroke="#3b2417" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M7 9.5v5.5M17 9.5v5.5" stroke="#7d5233" stroke-width="1.7" stroke-linecap="round"/>
    <rect x="5.5" y="14.5" width="13" height="5.5" rx="1.2" fill="#9aa6ae" stroke="#2c3438" stroke-width="1.4"/>
    <path d="M5.5 17.2h13M9.8 14.5v2.7M14.2 17.2V20" stroke="#5f6b72" stroke-width="1.05"/>
    <path d="M12 10.2c-1 1.4-1.8 2.4-1.8 3.3a1.8 1.8 0 0 0 3.6 0c0-.9-.8-1.9-1.8-3.3z" fill="#4ec3e0" stroke="#174a62" stroke-width="0.95"/>`,
  cliff: `
    <path d="M2.5 20 7 8l3.5 3L14 5l7.5 15z" fill="#9aa6ae" stroke="#2c3438" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M14 5l-1 5 3 2M7 8l1 4" stroke="#5f6b72" stroke-width="1.1" fill="none"/>
    <path d="M5 17c2-1 4-1 5 0" stroke="#4ea346" stroke-width="2" stroke-linecap="round"/>`,
  lock: `
    <rect x="5" y="10.5" width="14" height="10" rx="1.6" fill="#cdbb95" stroke="#3a3020" stroke-width="1.4"/>
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="#3a3020" stroke-width="1.8"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  rotate: `
    <path d="M19 12a7 7 0 1 1-2.1-5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/>
    <path d="M19.5 3.5v4.5H15" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
  minus: `<path d="M6 12h12" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>`,
  plus: `<path d="M12 6v12M6 12h12" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>`,
  exchange: `
    <path d="M4.5 8.5h13.5l-3.5-3.5M19.5 15.5H6l3.5 3.5" fill="none" stroke="#dfc48a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  friends: `
    <circle cx="9" cy="8" r="2.8" fill="#e3b98f" stroke="#3b2a1e" stroke-width="1.2"/>
    <path d="M3.5 19.5c.3-3.6 2.5-5.6 5.5-5.6s5.2 2 5.5 5.6z" fill="#5f8fb8" stroke="#1f3346" stroke-width="1.2"/>
    <circle cx="16.2" cy="9.2" r="2.3" fill="#e3b98f" stroke="#3b2a1e" stroke-width="1.1"/>
    <path d="M14 19.5h6.5c-.2-2.9-1.7-4.6-4.2-4.6-1 0-1.8.3-2.3.8" fill="#7ab562" stroke="#1d3d1f" stroke-width="1.1"/>`,
  pin: `
    <path d="M14.5 4.5l5 5-2 2-1.8-.6-3.2 3.2.8 3.1-1.6 1.6-3.4-3.4-4 4-1.3-1.3 4-4-3.4-3.4 1.6-1.6 3.1.8 3.2-3.2-.6-1.8z" fill="currentColor" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>`,
  hungry: `
    <circle cx="12" cy="12" r="8.5" fill="#7a2c22" stroke="#ffb396" stroke-width="1.6"/>
    <path d="M12 7.5v5.5M12 16.5v.5" stroke="#fff0d8" stroke-width="2.4" stroke-linecap="round"/>`,
  eye: `
    <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="2.8" fill="currentColor"/>`,
  eyeOff: `
    <path d="M3 3l18 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <path d="M10.6 6.2A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a16.8 16.8 0 0 1-3.3 3.9M6.7 6.7C4 8.5 2.5 12 2.5 12s3.5 6 9.5 6c1.6 0 3.1-.4 4.4-1.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  logout: `
    <path d="M10 4.5H5.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5H10M15 8l4.5 4-4.5 4M19.5 12H9.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  wifi: `
    <path d="M3 9.5a13 13 0 0 1 18 0M6.5 13a8.5 8.5 0 0 1 11 0M10 16.5a3.5 3.5 0 0 1 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <circle cx="12" cy="19.5" r="1.2" fill="currentColor"/>`,
  sound: `
    <path d="M4.5 9.5H8l4.8-4v13l-4.8-4H4.5z" fill="#d9c69e" stroke="#3a3020" stroke-width="1.3" stroke-linejoin="round"/>
    <path d="M16 9a4.5 4.5 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,
  music: `
    <path d="M9.5 17.5V6.5l10-2v11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="7" cy="18" r="2.5" fill="#ffd66b" stroke="#4a3512" stroke-width="1.2"/>
    <circle cx="17" cy="16" r="2.5" fill="#ffd66b" stroke="#4a3512" stroke-width="1.2"/>`,
  feedback: `
    <path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5H10.5L6 20.5V17H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5z" fill="#e8d4a6" stroke="#3a2d1b" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M8 9h8M8 12.5h5.5" stroke="#5b4428" stroke-width="1.65" stroke-linecap="round"/>`,
  camera: `
    <path d="M4.5 8h3l1.6-2h5.8l1.6 2h3A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-8A1.5 1.5 0 0 1 4.5 8z" fill="#cdbb95" stroke="#3a3020" stroke-width="1.3" stroke-linejoin="round"/>
    <circle cx="12" cy="13.5" r="3.3" fill="#2a434a" stroke="#3a3020" stroke-width="1.25"/>
    <circle cx="11" cy="12.5" r="1" fill="#e8f3f7"/>`,
  upload: `
    <rect x="3.5" y="5" width="17" height="14" rx="2" fill="#d9c69e" stroke="#3a3020" stroke-width="1.3"/>
    <circle cx="8.5" cy="9.5" r="1.5" fill="#ffd66b" stroke="#5b4428" stroke-width="0.9"/>
    <path d="M5.5 17l4.2-4.2 2.8 2.6 2.7-3.1 3.3 4.7z" fill="#5e9654" stroke="#284623" stroke-width="1.1" stroke-linejoin="round"/>`,
  bolt: `
    <path d="M13.5 2.5 5.2 13.2h5.5L9.8 21.5l9-11.2h-5.6z" fill="#ffd66b" stroke="#4a300c" stroke-width="1.4" stroke-linejoin="round"/>`,
  devtools: `
    <path d="M4.6 15.2a8.6 8.6 0 0 0 14.8 0" fill="none" stroke="#d8c296" stroke-width="2.1" stroke-linecap="round"/>
    <path d="M12 2.4v2.6" stroke="#f5c84b" stroke-width="2.3" stroke-linecap="round"/>
    <path d="M10.1 6.7 5.5 17.6l2.7.9 3.6-9.6z" fill="#efc154" stroke="#3b2410" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M5.5 17.6 4.4 21.3l3.6-2.9z" fill="#e2eaef" stroke="#2c3438" stroke-width="1.25" stroke-linejoin="round"/>
    <path d="M13.9 6.7 18.5 17.6l-2.7.9-3.6-9.6z" fill="#d49b34" stroke="#3b2410" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="M18.5 17.6 19.6 21.3l-3.6-2.9z" fill="#c5d1d8" stroke="#2c3438" stroke-width="1.25" stroke-linejoin="round"/>
    <circle cx="12" cy="14.9" r="1.7" fill="#ffe492" stroke="#3b2410" stroke-width="1.15"/>
    <circle cx="12" cy="6.8" r="3.1" fill="#f5c84b" stroke="#3b2410" stroke-width="1.4"/>
    <circle cx="12" cy="6.8" r="1.1" fill="#3b2410"/>`,
  arrowLeft: `
    <path d="M15.5 5.5 9 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
};

/** Returns an inline `<svg>` string for the given icon (sized via CSS `.tf-icon`). */
export function icon(name: IconName, extraClass = ''): string {
  return `<svg class="tf-icon ${extraClass}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}

export function itemIconFor(item: StorableItemId | SeedItemId | string): IconName {
  if (item.startsWith('SEED_')) return 'seed';
  switch (item) {
    case 'WOOD':
      return 'wood';
    case 'STONE':
      return 'stone';
    case 'MILLED_LUMBER':
      return 'lumber';
    case 'CUT_STONE':
      return 'cutstone';
    case 'WHEAT':
      return 'wheat';
    case 'FLOUR':
      return 'flour';
    case 'ANIMAL_FEED':
      return 'feed';
    case 'CARROT':
      return 'carrot';
    case 'CORN':
      return 'corn';
    case 'POTATO':
      return 'potato';
    case 'CABBAGE':
      return 'cabbage';
    case 'PUMPKIN':
      return 'pumpkin';
    case 'FISH':
    case 'SMOKED_FISH':
      return 'fish';
    case 'EGG':
      return 'egg';
    case 'WOOL':
      return 'wool';
    case 'MILK':
      return 'milk';
    case 'BUTTER':
    case 'CHEESE':
      return 'cheese';
    case 'CHICKEN_MEAT':
    case 'BEEF':
    case 'PORK':
    case 'ROAST_CHICKEN':
    case 'BEEF_STEW':
    case 'SMOKED_HAM':
    case 'HEARTY_POT_PIE':
      return 'meat';
    case 'WOVEN_CLOTH':
      return 'cloth';
    case 'BREAD':
    case 'CORNBREAD':
    case 'CARROT_CAKE':
    case 'PUMPKIN_PIE':
    case 'GRAND_FEAST':
    case 'FOOD':
      return 'food';
    default: {
      const def = ITEM_DEFINITIONS[item as StorableItemId];
      if (!def) return 'crate';
      return def.depot === 'WOOD' ? 'wood' : def.depot === 'STONE' ? 'stone' : 'wheat';
    }
  }
}

export function resourceIconFor(res: StorableItemId | SeedItemId | string): IconName {
  return itemIconFor(res);
}

export function buildingIconFor(type: string): IconName {
  switch (type) {
    case 'COTTAGE':
      return 'house';
    case 'FARM_PLOT':
    case 'WHEAT_FARM':
      return 'farm';
    case 'CHICKEN_COOP':
      return 'chicken';
    case 'SHEEP_PASTURE':
      return 'sheep';
    case 'COW_PASTURE':
      return 'cow';
    case 'PIG_PEN':
      return 'pig';
    case 'LOGGING_CAMP':
      return 'camp';
    case 'SAWMILL':
      return 'sawmill';
    case 'STONE_QUARRY':
      return 'quarry';
    case 'STONEMASON':
      return 'mason';
    case 'WOOD_STORAGE':
      return 'wood';
    case 'STONE_STORAGE':
      return 'stone';
    case 'GRANARY_BARN':
    case 'WHEAT_STORAGE':
      return 'stockpile';
    case 'WINDMILL':
      return 'windmill';
    case 'BAKERY':
      return 'hearth';
    case 'SMOKEHOUSE':
      return 'smokehouse';
    case 'DAIRY':
      return 'dairy';
    case 'LOOM':
      return 'loom';
    case 'TOWN_HALL':
      return 'townhall';
    case 'TOWN_WELL':
      return 'water';
    default:
      return 'hammer';
  }
}

export function pathIconFor(type: string): IconName {
  switch (type) {
    case 'WOOD_FENCE':
      return 'fence';
    case 'WOOD_GATE':
    case 'STONE_GATE':
    case 'STONE_ARCH_GATE':
      return 'gate';
    case 'STONE_WALL':
      return 'wall';
    case 'WOOD_TORCH':
      return 'torch';
    case 'STREET_LAMP':
      return 'lamp';
    case 'TRIMMED_HEDGE':
      return 'hedge';
    case 'WOOD_BENCH':
      return 'bench';
    default:
      return 'path';
  }
}

const PER_LEVEL_THUMB_TYPES: ReadonlySet<string> = new Set([
  'TOWN_HALL',
  'COTTAGE',
  'BAKERY',
  'WINDMILL',
  'SAWMILL',
  'FARM_PLOT',
  'LOGGING_CAMP',
  'STONE_QUARRY',
  'STONEMASON',
]);

export function buildingThumbUrl(type: string, level = 1): string {
  if (type === 'TOWN_WELL') {
    return '/assets/thumbs/town_well.webp';
  }
  const lv = Math.max(1, Math.min(10, Math.floor(level)));
  if (PER_LEVEL_THUMB_TYPES.has(type)) {
    return `/assets/thumbs/${type.toLowerCase()}_lv${lv}.webp`;
  }
  const tier = buildingTierForLevel(lv);
  return `/assets/thumbs/${type.toLowerCase()}_t${tier}.webp`;
}

export function pathThumbUrl(pathType: string): string {
  switch (pathType) {
    case 'DIRT_PATH':
      return '/assets/thumbs/path_dirt.webp';
    case 'COBBLE_PATH':
      return '/assets/thumbs/path_stone.webp';
    case 'WOOD_FENCE':
      return '/assets/thumbs/wood_fence.webp';
    case 'STONE_WALL':
      return '/assets/thumbs/stone_wall.webp';
    case 'WOOD_GATE':
      return '/assets/thumbs/wood_gate.webp';
    case 'STONE_GATE':
      return '/assets/thumbs/stone_gate.webp';
    case 'STONE_ARCH_GATE':
      return '/assets/thumbs/stone_arch_gate.webp';
    case 'TRIMMED_HEDGE':
      return '/assets/thumbs/trimmed_hedge.webp';
    case 'WOOD_BENCH':
      return '/assets/thumbs/wood_bench.webp';
    case 'WOOD_TORCH':
      return '/assets/thumbs/wood_torch.webp';
    case 'STREET_LAMP':
      return '/assets/thumbs/street_lamp.webp';
    default:
      return '/assets/thumbs/path_dirt.webp';
  }
}

export function obstacleThumbUrl(kind: string): string {
  switch (kind) {
    case 'BRAMBLES':
      return '/assets/thumbs/obstacle_brambles.webp';
    case 'DENSE_SHRUB':
      return '/assets/thumbs/obstacle_dense_shrub.webp';
    case 'FIELD_STONE':
      return '/assets/thumbs/obstacle_field_stone.webp';
    case 'MOSSY_BOULDER':
      return '/assets/thumbs/obstacle_mossy_boulder.webp';
    default:
      return '/assets/thumbs/obstacle_brambles.webp';
  }
}

export function treeThumbUrl(species: string): string {
  const lower = species.toLowerCase();
  if (lower === 'pine') return '/assets/thumbs/tree_pine_mature.webp';
  if (lower === 'birch') return '/assets/thumbs/tree_birch_mature.webp';
  return '/assets/thumbs/tree_oak_mature.webp';
}

export function thumb3dImg(url: string, extraClass = ''): string {
  const cls = extraClass ? `ui-thumb-3d ${extraClass}` : 'ui-thumb-3d';
  return `<img class="${cls}" src="${url}" alt="" decoding="async" />`;
}
