# PDF fonts

Noto Sans SC Regular and Bold are distributed under the adjacent SIL Open Font
License. These unmodified, Simplified Chinese subset OTF files come from the
official Noto CJK project:

- https://github.com/notofonts/noto-cjk/tree/main/Sans/SubsetOTF/SC
- https://github.com/notofonts/noto-cjk/blob/main/Sans/LICENSE

The runtime build copies this directory into `dist/pdf/fonts`. Fonts are used
only by the server-side PDF renderer and are subset into each generated file;
they are not part of the RSC browser bundle.
