import { useTheme } from '@emotion/react';
import styled from '@emotion/styled';
import { motion } from 'framer-motion';
import type { StatusTone } from '../../types/status-tone';
import { tonePalette } from '../../types/tone-palette';
import { LivePulse } from './live-pulse';
import { ProgressRing } from './progress-ring';
import { ScoreMeter } from './score-meter';
import { STAT_STRIP_DENSE_AT } from './stat-strip-density';
import type { StatVisual } from './stat-visual';
import { StepDots } from './step-dots';

/** One figure of the strip: a big value, an optional "of N", a label, and a small picture. */
export interface StatMetricProps {
  readonly label: string;
  /** A designed short form for Dense, such as "Units" for "Units of work". Never an ellipsis cut. */
  readonly shortLabel: string;
  readonly value: string;
  readonly total?: string;
  readonly tone?: StatusTone;
  readonly visual: StatVisual;
}

const Metric = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${({ theme }) => theme.space(3)};
  min-width: 0;
  padding: ${({ theme }) => `${theme.space(4)} ${theme.space(5)}`};
  &::before {
    content: '';
    position: absolute;
    top: 18%;
    bottom: 18%;
    left: 0;
    width: 1px;
    background: linear-gradient(180deg, transparent, rgba(255, 255, 255, 0.09), transparent);
  }

  @container stat-strip (max-width: ${STAT_STRIP_DENSE_AT}) {
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: ${({ theme }) => theme.space(1.5)};
    padding: ${({ theme }) => `${theme.space(3.5)} ${theme.space(2)} ${theme.space(4)}`};
    text-align: center;
    &::before {
      top: 22%;
      bottom: 22%;
    }
  }
`;

const Text = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;

  @container stat-strip (max-width: ${STAT_STRIP_DENSE_AT}) {
    align-items: center;
    gap: 6px;
  }
`;

const Value = styled(motion.span)<{ valueColor: string }>`
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  color: ${({ valueColor }) => valueColor};
  font-size: 24px;
  font-weight: ${({ theme }) => theme.font.weight.semibold};
  line-height: 1;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;

  @container stat-strip (max-width: ${STAT_STRIP_DENSE_AT}) {
    font-size: 22px;
    letter-spacing: -0.025em;
  }
`;

const Total = styled.span`
  color: ${({ theme }) => theme.color.textFaint};
  font-size: ${({ theme }) => theme.font.size.sm};
  font-weight: ${({ theme }) => theme.font.weight.medium};
  letter-spacing: 0;
`;

const Label = styled.span`
  overflow: hidden;
  color: ${({ theme }) => theme.color.textMuted};
  font-family: ${({ theme }) => theme.font.mono};
  font-size: 10px;
  font-weight: ${({ theme }) => theme.font.weight.semibold};
  letter-spacing: 0.12em;
  text-transform: uppercase;
  white-space: nowrap;

  @container stat-strip (max-width: ${STAT_STRIP_DENSE_AT}) {
    display: none;
  }
`;

const ShortLabel = styled.span`
  display: none;
  color: ${({ theme }) => theme.color.textMuted};
  font-family: ${({ theme }) => theme.font.mono};
  font-size: 10px;
  font-weight: ${({ theme }) => theme.font.weight.semibold};
  letter-spacing: 0.14em;
  text-transform: uppercase;

  @container stat-strip (max-width: ${STAT_STRIP_DENSE_AT}) {
    display: block;
  }
`;

const Visual = styled.div`
  flex-shrink: 0;
  display: grid;
  place-items: center;

  @container stat-strip (max-width: ${STAT_STRIP_DENSE_AT}) {
    display: none;
  }
`;

/** A metric with a large, tabular value, a mono label beneath it, and its picture on the right. */
export function StatMetric({ label, shortLabel, value, total, tone, visual }: StatMetricProps) {
  const theme = useTheme();
  const valueColor = tone === undefined ? theme.color.text : tonePalette(theme, tone).fg;
  return (
    <Metric>
      <Text>
        <Value key={value} valueColor={valueColor} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={theme.motion.spring}>
          {value}
          {total !== undefined && <Total>of {total}</Total>}
        </Value>
        <Label>{label}</Label>
        <ShortLabel>{shortLabel}</ShortLabel>
      </Text>
      <Visual>
        {visual.kind === 'ring' && <ProgressRing ratio={visual.ratio} />}
        {visual.kind === 'steps' && <StepDots done={visual.done} total={visual.total} currentLive={visual.currentLive} />}
        {visual.kind === 'meter' && <ScoreMeter value={visual.value} max={visual.max} />}
        {visual.kind === 'pulse' && <LivePulse active={visual.active} />}
      </Visual>
    </Metric>
  );
}
