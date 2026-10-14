import { Fragment } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Card, CardActionArea, Typography } from '@mui/material';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import type { ChainStep } from '../lib/chain';

export type { ChainStep } from '../lib/chain';

/**
 * Stellt die vollständige Verbindungskette dar:
 * Switch-Port -> Patchfeld -> Datendose -> Endgerät (oder umgekehrt).
 * Schritte mit `to` sind echte Links (Tastatur, „in neuem Tab öffnen"), Schritte
 * mit `onClick` Buttons; der aktuelle Schritt (`current`) ist hervorgehoben.
 * Die Schritte kommen aus `lib/chain.ts` (chainFromPort/Outlet/Device/PanelPort).
 */
export function ConnectionChain({ steps }: { steps: ChainStep[] }) {
  return (
    <Box
      component="ol"
      aria-label="Verbindungskette"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        maxWidth: 460,
        listStyle: 'none',
        m: 0,
        p: 0,
      }}
    >
      {steps.map((step, i) => {
        const interactive = !!step.to || !!step.onClick;
        const content = (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ display: 'flex', color: step.color ?? 'text.secondary', fontSize: 22 }} aria-hidden>
              {step.icon}
            </Box>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {step.label}
              </Typography>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, lineHeight: 1.2, wordBreak: 'break-word' }}>
                {step.value}
              </Typography>
              {step.sub && (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  {step.sub}
                </Typography>
              )}
            </Box>
            {step.color && (
              <Box
                aria-hidden
                sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: step.color, flexShrink: 0 }}
              />
            )}
          </Box>
        );
        return (
          <Fragment key={i}>
            <Card
              component="li"
              sx={{
                borderLeft: step.color ? `4px solid ${step.color}` : undefined,
                ...(step.current && {
                  borderColor: 'primary.main',
                  boxShadow: (t) => `0 0 0 1px ${t.palette.primary.main}`,
                }),
              }}
            >
              {step.members ? (
                <Box sx={{ p: 1.5 }}>
                  <Typography variant="caption" color="text.secondary">{step.label}</Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{step.value}</Typography>
                  <Box component="ul" aria-label={step.label} sx={{ listStyle: 'none', p: 0, mt: 1, mb: 0,
                    display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
                    {step.members.map((member) => <Card key={member.to ?? member.value} component="li"
                      variant="outlined" sx={member.current ? { borderColor: 'primary.main' } : undefined}>
                      <CardActionArea component={RouterLink} to={member.to!} aria-current={member.current ? 'true' : undefined} sx={{ p: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>{member.value}</Typography>
                        {member.sub && <Typography variant="caption" color="text.secondary">{member.sub}</Typography>}
                      </CardActionArea>
                    </Card>)}
                  </Box>
                </Box>
              ) : step.to ? (
                <CardActionArea
                  component={RouterLink}
                  to={step.to}
                  sx={{ p: 1.5 }}
                  aria-current={step.current ? 'true' : undefined}
                >
                  {content}
                </CardActionArea>
              ) : (
                <CardActionArea
                  disabled={!interactive}
                  onClick={step.onClick}
                  sx={{ p: 1.5 }}
                  aria-current={step.current ? 'true' : undefined}
                >
                  {content}
                </CardActionArea>
              )}
            </Card>
            {i < steps.length - 1 && (
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 0.5 }} aria-hidden>
                <ArrowDownwardIcon color="action" />
              </Box>
            )}
          </Fragment>
        );
      })}
    </Box>
  );
}
