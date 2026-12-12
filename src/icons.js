import {
  AlarmClock, AlignCenter, AlignLeft, AlignRight, AppWindow, Baseline, Bell, Bold, BookOpen, CalendarDays, Check,
  ChevronLeft, ChevronRight, CircleHelp, Clock, Download, Droplet, Ellipsis, Eraser, ExternalLink, File, Highlighter, Image, Italic,
  Keyboard, Layers, LayoutGrid, Lightbulb, Link, List, ListChecks, ListOrdered, Lock, LockOpen, Menu, Mic, Minus,
  Monitor, Moon, Move, Palette, Paperclip, Pencil, PenLine, Pin, PinOff, Plus, Quote, Redo2, Repeat, Search, Sparkles, Square, SquareCheck,
  StickyNote, Strikethrough, Sun, Tag, Trash2, Type, Underline, Undo2, Upload, X
} from "lucide";

const nodes = {
  alarm: AlarmClock, window: AppWindow, bell: Bell, bold: Bold, book: BookOpen, calendar: CalendarDays,
  check: Check, left: ChevronLeft, right: ChevronRight, help: CircleHelp, clock: Clock, download: Download,
  droplet: Droplet, external: ExternalLink, image: Image, italic: Italic, keyboard: Keyboard, layers: Layers,
  grid: LayoutGrid, idea: Lightbulb, link: Link, list: List, todos: ListChecks, lock: Lock, unlock: LockOpen,
  menu: Menu, mic: Mic, minus: Minus, monitor: Monitor, moon: Moon, palette: Palette, pin: Pin, unpin: PinOff,
  plus: Plus, quote: Quote, redo: Redo2, repeat: Repeat, search: Search, sparkles: Sparkles, square: Square,
  squareCheck: SquareCheck, note: StickyNote, sun: Sun, tag: Tag, trash: Trash2, undo: Undo2, upload: Upload, x: X,
  alignLeft: AlignLeft, alignCenter: AlignCenter, alignRight: AlignRight, textColor: Baseline, eraser: Eraser,
  highlighter: Highlighter, olist: ListOrdered, pen: PenLine, strike: Strikethrough, type: Type, underline: Underline,
  move: Move, file: File, clip: Paperclip, more: Ellipsis, rename: Pencil
};

export function icon(name, size = 18, strokeWidth = 1.9) {
  const node = nodes[name];
  if (!node) return "";
  const children = node.map(([tag, attrs]) =>
    `<${tag} ${Object.entries(attrs).map(([key, value]) => `${key}="${value}"`).join(" ")}/>`
  ).join("");
  return `<svg class="icon" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children}</svg>`;
}
