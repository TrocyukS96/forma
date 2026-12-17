import Image from 'next/image';
import mark from '@/app/icon.svg';

interface AppLogoProps {
  className?: string;
  size?: number;
}

export function AppLogo({ className, size = 40 }: AppLogoProps) {
  return (
    <Image src={mark} alt="Forma" width={size} height={size} className={className} unoptimized />
  );
}
