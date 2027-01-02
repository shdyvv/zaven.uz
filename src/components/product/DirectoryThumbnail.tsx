import React, { useState } from 'react';
import { Grid, Tag, Sparkles } from 'lucide-react';

const categoryImages: Record<string, string> = {
  'cat-home': 'home',
  'cat-phone': 'phone',
  'cat-gadgets': 'tech',
  'cat-gifts': 'gifts',
  'cat-auto': 'auto',
  'uy-rozgor-buyumlari': 'home',
  'telefon-aksessuarlari': 'phone',
  'kundalik-texnika': 'tech',
  'sovgalar-va-foydali-jihozlar': 'gifts',
  'avto-va-sayohat': 'auto',
};

const defaultPhotoIds = [
  '1556911220-e15b29be8c8f',
  '1583394838336-acd977736f90',
  '1507473885765-e6ed057f782c',
  '1513519245088-0e12902e5a38',
  '1449965408869-eaa3f722e40d',
];

type ThumbnailKind = 'discount' | 'new' | 'all';

const localImage = (name: string) =>
  `${import.meta.env.BASE_URL}category-thumbnails/${name}.jpg`;

export function DirectoryThumbnail({
  categoryId,
  categorySlug,
  image,
  kind,
}: {
  categoryId?: string;
  categorySlug?: string;
  image?: string;
  kind?: ThumbnailKind;
}) {
  const [failed, setFailed] = useState(false);
  const name = kind === 'discount' ? 'discount' : kind === 'new' ? 'new' : categoryImages[categorySlug || ''] || categoryImages[categoryId || ''];
  const customImage = image && !defaultPhotoIds.some((id) => image.includes(id));
  const src = kind ? (name ? localImage(name) : image) : customImage ? image : name ? localImage(name) : image;
  const frame = 'w-11 h-11 rounded-xl overflow-hidden shrink-0 border border-[#426357] bg-[#18332b]';

  if (kind === 'all') {
    return (
      <span aria-hidden="true" className={`${frame} grid grid-cols-2 grid-rows-2 gap-px`}>
        {['home', 'phone', 'tech', 'gifts'].map((item) => (
          <img key={item} src={localImage(item)} alt="" className="w-full h-full min-h-0 object-cover" />
        ))}
      </span>
    );
  }

  return (
    <span aria-hidden="true" className={`${frame} flex items-center justify-center`}>
      {src && !failed ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : kind === 'discount' ? (
        <Tag className="w-5 h-5 text-[#C89D54]" />
      ) : kind === 'new' ? (
        <Sparkles className="w-5 h-5 text-[#C89D54]" />
      ) : (
        <Grid className="w-5 h-5 text-emerald-300" />
      )}
    </span>
  );
}
