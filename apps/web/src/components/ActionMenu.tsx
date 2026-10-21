import { useId, useState } from 'react';
import { Button, Divider, ListItemIcon, ListItemText, Menu, MenuItem } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Link as RouterLink } from 'react-router-dom';
import type { HeaderAction } from './PageHeader';

/** Flache Aktionsgruppe: auch per Tastatur und Touch vollständig bedienbar. */
export function ActionMenu({ label, items }: { label: string; items: HeaderAction[] }) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!items.length) return null;
  return (
    <>
      <Button
        id={id}
        variant="outlined"
        endIcon={<ExpandMoreIcon />}
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        aria-controls={anchor ? `${id}-menu` : undefined}
        onClick={(event) => setAnchor(event.currentTarget)}
        sx={{ displayPrint: 'none' }}
      >
        {label}
      </Button>
      <Menu
        id={`${id}-menu`}
        anchorEl={anchor}
        open={Boolean(anchor)}
        onClose={() => setAnchor(null)}
        slotProps={{ list: { 'aria-labelledby': id }, paper: { sx: { maxWidth: 'calc(100vw - 32px)' } } }}
      >
        {items.flatMap((item) => [
          ...(item.dividerBefore ? [<Divider key={`${item.key}-divider`} />] : []),
          <MenuItem
            key={item.key}
            disabled={item.disabled}
            {...(item.to ? { component: RouterLink, to: item.to } : {})}
            onClick={() => {
              setAnchor(null);
              item.onClick?.();
            }}
            sx={{ whiteSpace: 'normal' }}
          >
            {item.icon && <ListItemIcon>{item.icon}</ListItemIcon>}
            <ListItemText primary={item.label} secondary={item.disabled ? item.disabledReason : undefined} />
          </MenuItem>,
        ])}
      </Menu>
    </>
  );
}
