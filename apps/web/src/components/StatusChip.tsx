import { Chip, type ChipProps } from '@mui/material';
import { contrastText } from '../theme';

export interface StatusChipProps extends Omit<ChipProps, 'color' | 'variant'> {
  label: ChipProps['label'];
  /** Hintergrundfarbe (Hex/rgb); die Textfarbe wird kontrastsicher gewählt. */
  color: string | null | undefined;
  /** `outlined`: farbiger Rahmen/Text statt gefüllter Fläche. */
  variant?: 'filled' | 'outlined';
}

/**
 * Farbiger Status-Chip mit automatisch lesbarer Textfarbe (WCAG AA), z. B. für
 * Port-Status, Geräte-Lebenszyklus oder Kategorien:
 *
 *   <StatusChip label={portStatusLabel[p.status]} color={portStatusColor[p.status]} />
 */
export function StatusChip({ label, color, variant = 'filled', size = 'small', sx, ...rest }: StatusChipProps) {
  const bg = color || undefined;
  return (
    <Chip
      size={size}
      label={label}
      variant={variant}
      sx={
        variant === 'outlined'
          ? { borderColor: bg, color: bg, fontWeight: 600, ...sx }
          : { bgcolor: bg, color: contrastText(bg), fontWeight: 600, ...sx }
      }
      {...rest}
    />
  );
}
