import { TableContainer, Table, type TableProps } from '@mui/material';
import type { ReactNode } from 'react';

/**
 * MUI-Tabelle in einem horizontal scrollbaren Container (P2 „Responsive").
 * Auf schmalen Displays (Tablet/Handy) wird die Tabelle nicht gequetscht,
 * sondern bleibt lesbar und lässt sich seitlich scrollen, statt die ganze
 * Seite zu überbreitern. Reicht alle Table-Props (size, sx …) durch.
 */
export function ScrollTable({ children, ...tableProps }: TableProps & { children: ReactNode }) {
  return (
    <TableContainer sx={{ overflowX: 'auto' }}>
      <Table {...tableProps}>{children}</Table>
    </TableContainer>
  );
}
