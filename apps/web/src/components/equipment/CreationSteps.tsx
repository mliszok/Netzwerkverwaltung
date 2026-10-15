import { Box, Step, StepLabel, Stepper, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export interface CreationFlow {
  catalog: ReactNode;
  context?: string;
}

export function CreationSteps({ step, context }: { step: number; context?: string }) {
  return (
    <Box sx={{ mb: 2 }}>
      {context && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, overflowWrap: 'anywhere' }}>
          {context}
        </Typography>
      )}
      <Stepper
        activeStep={step}
        alternativeLabel
        sx={{ '& .MuiStepLabel-label': { fontSize: { xs: 11, sm: 13 } }, '& .MuiStep-root': { px: 0.5 } }}
      >
        {['Typ', 'Angaben', 'Standort & Anschluss', 'Prüfen'].map((label) => (
          <Step key={label}>
            <StepLabel>{label}</StepLabel>
          </Step>
        ))}
      </Stepper>
    </Box>
  );
}
