// File and folder icons from the VS Code Material Icon Theme. Which icon fits which file is decided by the
// theme's own manifest; this only looks names up in it, the way VS Code does (exact name, then longest extension).
import manifest from 'material-icon-theme/dist/material-icons.json';

type Map = Record<string, string>;
const urlOf = (icon: string) => `/icons/${(manifest.iconDefinitions as Record<string, { iconPath: string }>)[icon]?.iconPath.split('/').pop() ?? `${icon}.svg`}`;

export function fileIconUrl(path: string) {
  const name = path.split('/').pop()!.toLowerCase();
  const byName = (manifest.fileNames as Map)[name];
  if (byName) return urlOf(byName);
  const parts = name.split('.');
  for (let i = 1; i < parts.length; i++) {
    const icon = (manifest.fileExtensions as Map)[parts.slice(i).join('.')];
    if (icon) return urlOf(icon);
  }
  return urlOf(manifest.file);
}

/** For merged folders ("src/app") the last segment decides. */
export function folderIconUrl(name: string, open: boolean) {
  const last = name.split('/').pop()!.toLowerCase();
  const icon = ((open ? manifest.folderNamesExpanded : manifest.folderNames) as Map)[last];
  return urlOf(icon ?? (open ? manifest.folderExpanded : manifest.folder));
}
