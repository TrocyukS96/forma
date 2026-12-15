import type { LucideIcon } from 'lucide-react';
import {
  Banknote,
  Briefcase,
  Bus,
  Car,
  Dumbbell,
  Film,
  Gift,
  GraduationCap,
  HandCoins,
  Heart,
  Home,
  Landmark,
  Laptop,
  MoreHorizontal,
  PawPrint,
  Plane,
  Scissors,
  Shirt,
  ShoppingBasket,
  TrendingUp,
  Users,
  UtensilsCrossed,
} from 'lucide-react';
import { UNKNOWN_CATEGORY_ICON, type CategoryIconId } from './category-catalog';

const ICONS: Record<CategoryIconId, LucideIcon> = {
  'shopping-basket': ShoppingBasket,
  home: Home,
  car: Car,
  bus: Bus,
  'paw-print': PawPrint,
  heart: Heart,
  dumbbell: Dumbbell,
  utensils: UtensilsCrossed,
  'graduation-cap': GraduationCap,
  briefcase: Briefcase,
  laptop: Laptop,
  users: Users,
  gift: Gift,
  plane: Plane,
  banknote: Banknote,
  landmark: Landmark,
  more: MoreHorizontal,
  shirt: Shirt,
  scissors: Scissors,
  film: Film,
  'hand-coins': HandCoins,
  'trending-up': TrendingUp,
};

export function getCategoryIcon(iconId: string): LucideIcon {
  if (iconId in ICONS) return ICONS[iconId as CategoryIconId];
  return ICONS[UNKNOWN_CATEGORY_ICON];
}
