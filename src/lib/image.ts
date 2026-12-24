/**
 * Réduit une photo prise au téléphone (souvent 3 à 8 Mo) pour qu'elle tienne dans le classeur
 * et se charge vite même avec peu de réseau.
 */
export async function reduireImage(fichier: File, cote = 1280, maxCaracteres = 550000): Promise<string> {
  if (!fichier.type.startsWith('image/')) throw new Error('Choisis une photo.');
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error('Cette photo ne peut pas être lue. Essaie une autre photo.'));
      i.src = url;
    });
    let taille = cote;
    for (let essai = 0; essai < 6; essai++) {
      const r = Math.min(1, taille / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * r));
      c.height = Math.max(1, Math.round(img.naturalHeight * r));
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.78, 0.68, 0.58]) {
        const d = c.toDataURL('image/jpeg', q);
        if (d.length <= maxCaracteres) return d;
      }
      taille = Math.round(taille * 0.8);
    }
    throw new Error('La photo est trop lourde.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Photo de profil : un carré pris au centre de la photo. */
export async function portraitCarre(fichier: File, cote = 320, maxCaracteres = 140000): Promise<string> {
  if (!fichier.type.startsWith('image/')) throw new Error('Choisis une photo.');
  const url = URL.createObjectURL(fichier);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ko(new Error('Cette photo ne peut pas être lue. Essaie une autre photo.'));
      i.src = url;
    });
    const c = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - c) / 2;
    const sy = Math.max(0, (img.naturalHeight - c) / 2 - c * 0.08); // un peu vers le haut : le visage
    for (const [t, q] of [[cote, 0.8], [cote, 0.65], [240, 0.65], [180, 0.6]] as const) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = t;
      const ctx = cv.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, t, t);
      ctx.drawImage(img, sx, sy, c, c, 0, 0, t, t);
      const d = cv.toDataURL('image/jpeg', q);
      if (d.length <= maxCaracteres) return d;
    }
    throw new Error('La photo est trop lourde.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
