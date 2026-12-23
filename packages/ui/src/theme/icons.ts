// Stackpos icons (spec 0005): every built in Astryx meaning mapped to a Lucide icon from our own pinned
// `lucide-react`, so the icon set and its version belong to Stackpos, not to the base theme package.
// App and module code imports other Lucide icons one by one (`import { Receipt } from 'lucide-react'`).
import type { IconRegistry } from '@astryxdesign/core/Icon';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  Check,
  CheckCheck,
  CircleCheck,
  CircleX,
  Clock,
  Columns3,
  Copy,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ExternalLink,
  EyeOff,
  Funnel,
  GripVertical,
  Info,
  Menu,
  Mic,
  MoreHorizontal,
  Search,
  Square,
  TriangleAlert,
  Upload,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import { createElement } from 'react';

const props = { size: '1em', 'aria-hidden': true } as const;

// `createElement`, not JSX: the theme build loads this file with the classic JSX transform.
const icon = (Glyph: LucideIcon) => createElement(Glyph, props);

/** The Astryx meaning names, each drawn with a Lucide icon at the surrounding text size. */
export const stackposIcons: IconRegistry = {
  close: icon(X),
  chevronDown: icon(ChevronDown),
  chevronLeft: icon(ChevronLeft),
  chevronRight: icon(ChevronRight),
  chevronsLeft: icon(ChevronsLeft),
  chevronsRight: icon(ChevronsRight),
  check: icon(Check),
  success: icon(CircleCheck),
  error: icon(CircleX),
  warning: icon(TriangleAlert),
  info: icon(Info),
  calendar: icon(Calendar),
  clock: icon(Clock),
  externalLink: icon(ExternalLink),
  menu: icon(Menu),
  moreHorizontal: icon(MoreHorizontal),
  search: icon(Search),
  upload: icon(Upload),
  arrowUp: icon(ArrowUp),
  arrowDown: icon(ArrowDown),
  arrowsUpDown: icon(ArrowUpDown),
  funnel: icon(Funnel),
  eyeSlash: icon(EyeOff),
  viewColumns: icon(Columns3),
  copy: icon(Copy),
  checkDouble: icon(CheckCheck),
  wrench: icon(Wrench),
  stop: icon(Square),
  microphone: icon(Mic),
  drag: icon(GripVertical),
};
