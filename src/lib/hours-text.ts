import { DAY_END_HOUR, DAY_START_HOUR, formatHour } from '../../worker/rules';

/** "07:00–19:00": the office hours, always from rules.ts. */
export const openingHoursText = (): string => `${formatHour(DAY_START_HOUR)}–${formatHour(DAY_END_HOUR)}`;
