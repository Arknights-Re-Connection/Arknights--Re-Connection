import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { ScreenOrientation } from '@capacitor/screen-orientation';

declare global {
  interface Window { reconnectionDesktop?: { platform: string; toggleFullscreen(): Promise<boolean>; close(): Promise<void>; saveFile(name: string, contents: string): Promise<boolean> } }
}
export const nativeMobile = Capacitor.isNativePlatform();
export const desktopClient = !!window.reconnectionDesktop;
export const platformName = nativeMobile ? Capacitor.getPlatform().toUpperCase() : desktopClient ? 'WINDOWS' : 'WEB';
export async function toggleFullscreen() {
  if (window.reconnectionDesktop) return window.reconnectionDesktop.toggleFullscreen();
  if (nativeMobile) return;
  if (document.fullscreenElement) await document.exitFullscreen();
  else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
}
export async function exitGame() {
  if (window.reconnectionDesktop) await window.reconnectionDesktop.close();
  else if (nativeMobile) await App.exitApp();
}
export async function exportGameFile(name: string, contents: string) {
  if (window.reconnectionDesktop) return await window.reconnectionDesktop.saveFile(name, contents) ? 'saved' : 'cancelled';
  if (!nativeMobile) return false;
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  const file = await Filesystem.writeFile({ path: name, data: contents, directory: Directory.Cache, encoding: Encoding.UTF8 });
  await Share.share({ title: '再连接 · 私有对局存档', url: file.uri, dialogTitle: '导出对局存档' });
  return 'system';
}
export function listenNative(onBack: () => void, onActive: (active: boolean) => void) {
  if (!nativeMobile) return () => {};
  const back = App.addListener('backButton', onBack);
  const active = App.addListener('appStateChange', event => onActive(event.isActive));
  void ScreenOrientation.lock({ orientation: 'landscape' }).catch(() => {});
  return () => { void back.then(handle => handle.remove()); void active.then(handle => handle.remove()); };
}
