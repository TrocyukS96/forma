'use client';

import type { LucideIcon } from 'lucide-react';
import {
  Baby,
  BookOpen,
  Briefcase,
  Circle,
  Coffee,
  Dumbbell,
  FolderKanban,
  GraduationCap,
  Heart,
  House,
  Laptop,
  Leaf,
  Moon,
  Music,
  Palette,
  ShoppingBag,
  Sun,
  Users,
} from 'lucide-react';
import type { LifeAreaIcon } from '@/shared/lib/time-tracking/life-areas';

const ICONS: Record<LifeAreaIcon, LucideIcon> = {
  briefcase: Briefcase,
  'graduation-cap': GraduationCap,
  dumbbell: Dumbbell,
  users: Users,
  house: House,
  coffee: Coffee,
  'folder-kanban': FolderKanban,
  circle: Circle,
  heart: Heart,
  'book-open': BookOpen,
  palette: Palette,
  music: Music,
  leaf: Leaf,
  baby: Baby,
  'shopping-bag': ShoppingBag,
  laptop: Laptop,
  sun: Sun,
  moon: Moon,
};

export function LifeAreaIcon({ name, className }: { name: string; className?: string }) {
  const Icon = name in ICONS ? ICONS[name as LifeAreaIcon] : Circle;
  return <Icon className={className} aria-hidden />;
}
