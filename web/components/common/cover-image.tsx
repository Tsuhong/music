'use client';

import type { ImgHTMLAttributes } from 'react';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
const placeholder = basePath + '/cover-placeholder.svg';

export default function CoverImage({ alt = '', ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  return (
    // These covers are prebuilt static files with no image optimization server.
    // eslint-disable-next-line @next/next/no-img-element
    <img {...props} alt={alt} data-archive-cover="" onLoad={event => {
      event.currentTarget.setAttribute('data-cover-loaded', '');
    }} onError={event => {
      const image = event.currentTarget;
      if (image.getAttribute('src') !== placeholder) image.src = placeholder;
    }} />
  );
}

