/** Exact, reviewable transform allowed on the immutable FET laboratory source: external font links only. */
export function integrateFetLab(original) {
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const links = [
    '<link rel="preconnect" href="https://fonts.googleapis.com">',
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Condensed:wght@500;600&family=IBM+Plex+Sans:ital,wght@0,400;0,500;0,600;1,400&display=swap">'
  ];
  let result = original;
  for (const link of links) {
    const line = link + eol;
    if (result.split(line).length !== 2) throw new Error('FET font link anchor must be unique: ' + link);
    result = result.replace(line, '');
  }
  return result;
}
