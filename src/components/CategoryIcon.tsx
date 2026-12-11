import {
  ArrowLeftRight,
  Car,
  Home,
  Package,
  Plane,
  Receipt,
  ShoppingCart,
  Utensils,
} from 'lucide-react';
import type { ExpenseCategory } from '../types/domain';

interface CategoryIconProps {
  category: ExpenseCategory;
  className?: string;
}

export function CategoryIcon({ category, className = 'w-5 h-5' }: CategoryIconProps) {
  switch (category) {
    case 'groceries':
      return <ShoppingCart className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'bills':
      return <Receipt className={className} />;
    case 'dining':
      return <Utensils className={className} />;
    case 'transport':
      return <Car className={className} />;
    case 'travel':
      return <Plane className={className} />;
    case 'settlement':
      return <ArrowLeftRight className={className} />;
    case 'other':
    default:
      return <Package className={className} />;
  }
}
