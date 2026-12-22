/**
 * Runs before the page is drawn, so a saved theme never flashes the wrong colours.
 * It reads the same key that lib/theme.ts writes.
 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('forgepay-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
