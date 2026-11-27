import React from 'react';
import {
  Armchair,
  BookOpen,
  Building2,
  Dumbbell,
  Footprints,
  Gamepad2,
  Headphones,
  Home,
  Laptop,
  Package,
  Refrigerator,
  Shirt,
  Smartphone,
  Sparkles,
  Utensils,
  Watch,
  Wrench,
} from 'lucide-react';

interface CategoryIconProps {
  name: string;
  className?: string;
}

export const CategoryIcon: React.FC<CategoryIconProps> = ({
  name,
  className = 'w-5 h-5',
}) => {
  switch (name) {
    case 'Smartphone':
      return <Smartphone className={className} />;
    case 'Laptop':
      return <Laptop className={className} />;
    case 'Headphones':
      return <Headphones className={className} />;
    case 'Shirt':
      return <Shirt className={className} />;
    case 'Footprints':
      return <Footprints className={className} />;
    case 'Armchair':
      return <Armchair className={className} />;
    case 'Home':
      return <Home className={className} />;
    case 'Sparkles':
      return <Sparkles className={className} />;
    case 'Dumbbell':
      return <Dumbbell className={className} />;
    case 'Watch':
      return <Watch className={className} />;
    case 'Refrigerator':
      return <Refrigerator className={className} />;
    case 'Gamepad2':
      return <Gamepad2 className={className} />;
    case 'BookOpen':
      return <BookOpen className={className} />;
    case 'Utensils':
      return <Utensils className={className} />;
    case 'Building2':
      return <Building2 className={className} />;
    case 'Wrench':
      return <Wrench className={className} />;
    default:
      return <Package className={className} />;
  }
};
