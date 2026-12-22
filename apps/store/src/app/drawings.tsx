import type { ReactNode } from 'react';
import type { ProductId } from '@/lib/catalogue';

const INK = '#17191a';
const GREEN = '#0a4a3c';
const YELLOW = '#ffc72c';
const BRASS = '#c98a1b';
const CLAY = '#b5552f';

// Flat drawings in the manner of enamel signs. They are decoration: the name of
// each product stands beside its picture.
const DRAWINGS: Record<ProductId, ReactNode> = {
  'masala-chai': (
    <>
      <path d="M62 36h76l8 18v98H54V54z" fill={GREEN} />
      <path d="M62 36h76l8 18H54z" fill="#073629" />
      <path d="M62 30h76v8H62z" fill={YELLOW} />
      <rect x="66" y="72" width="68" height="60" fill="#fff" />
      <path d="M82 100h36l-5 24H87z" fill={CLAY} />
      <path
        d="M92 82c-5 5 5 7 0 13M108 82c-5 5 5 7 0 13"
        stroke={INK}
        strokeWidth="3.5"
        fill="none"
        strokeLinecap="round"
      />
    </>
  ),
  'assam-breakfast': (
    <>
      <rect x="54" y="50" width="92" height="102" fill={INK} />
      <ellipse cx="100" cy="50" rx="46" ry="11" fill="#3b4043" />
      <rect x="64" y="30" width="72" height="20" fill={INK} />
      <ellipse cx="100" cy="30" rx="36" ry="8" fill="#3b4043" />
      <rect x="54" y="78" width="92" height="50" fill={YELLOW} />
      <path d="M100 86c18 6 18 28 0 36-18-8-18-30 0-36z" fill={GREEN} />
      <path d="M100 90v30M100 104l8-6M100 112l-8-6" stroke={YELLOW} strokeWidth="2.5" />
    </>
  ),
  'brass-kettle': (
    <>
      <path
        d="M66 66c4-44 64-44 68 0"
        stroke={INK}
        strokeWidth="8"
        fill="none"
        strokeLinecap="round"
      />
      <path d="M134 104l34-34 8 6-26 48z" fill="#a66f10" />
      <path
        d="M50 118c0-34 22-52 50-52s50 18 50 52c0 14-6 26-14 34H64c-8-8-14-20-14-34z"
        fill={BRASS}
      />
      <path d="M72 70c8-6 48-6 56 0l-3 8H75z" fill="#a66f10" />
      <circle cx="100" cy="60" r="6" fill={INK} />
      <path
        d="M64 104c2-10 7-17 14-21"
        stroke="#f3cf86"
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
      />
    </>
  ),
  'clay-cups': (
    <>
      <path d="M72 44h56l-8 50H80z" fill="#c9683e" />
      <ellipse cx="100" cy="44" rx="28" ry="7" fill="#7d3517" />
      <path d="M38 96h56l-8 56H46z" fill={CLAY} />
      <ellipse cx="66" cy="96" rx="28" ry="7" fill="#7d3517" />
      <path d="M106 96h56l-8 56h-40z" fill={CLAY} />
      <ellipse cx="134" cy="96" rx="28" ry="7" fill="#7d3517" />
      <path d="M43 122h46M111 122h46M77 68h46" stroke="#e08c63" strokeWidth="3" />
    </>
  ),
};

export const ProductDrawing = ({ id }: { id: ProductId }) => (
  <svg viewBox="0 0 200 180" aria-hidden="true" className="h-full w-full">
    <path d="M20 152h160" stroke={INK} strokeWidth="4" strokeLinecap="round" />
    {DRAWINGS[id]}
  </svg>
);
