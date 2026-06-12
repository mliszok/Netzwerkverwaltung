import { Box, Card, CardActionArea, Chip, Typography } from '@mui/material';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import { Fragment } from 'react';

export interface ChainStep {
  icon: string;
  label: string;
  value: string;
  sub?: string;
  color?: string;
  onClick?: () => void;
}

/**
 * Stellt die vollstaendige Verbindungskette dar:
 * Switch-Port -> Patchfeld -> Datendose -> Endgeraet (oder umgekehrt).
 * Jedes Element ist anklickbar und fuehrt zur jeweiligen Detailansicht.
 */
export function ConnectionChain({ steps }: { steps: ChainStep[] }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', maxWidth: 460 }}>
      {steps.map((step, i) => (
        <Fragment key={i}>
          <Card
            sx={{
              borderLeft: step.color ? `4px solid ${step.color}` : undefined,
            }}
          >
            <CardActionArea disabled={!step.onClick} onClick={step.onClick} sx={{ p: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <Typography sx={{ fontSize: 22 }}>{step.icon}</Typography>
                <Box sx={{ flexGrow: 1 }}>
                  <Typography variant="caption" color="text.secondary">{step.label}</Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600, lineHeight: 1.2 }}>
                    {step.value}
                  </Typography>
                  {step.sub && (
                    <Typography variant="body2" color="text.secondary">{step.sub}</Typography>
                  )}
                </Box>
                {step.color && <Chip size="small" sx={{ bgcolor: step.color, color: '#fff' }} label=" " />}
              </Box>
            </CardActionArea>
          </Card>
          {i < steps.length - 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 0.5 }}>
              <ArrowDownwardIcon color="action" />
            </Box>
          )}
        </Fragment>
      ))}
    </Box>
  );
}
