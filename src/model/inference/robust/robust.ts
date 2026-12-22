/**
 * The robust regression of a straight line (contract 53): M-estimation (MASS::rlm) with the psi function of Huber or Tukey's bisquare, beside the least-squares fit. It is kept in
 * the settings of the linear regression (`robust`) and chosen in Options; only for a straight line (with or without the origin) with Y as it is and no weights.
 */
export type RobustPsi = 'huber' | 'bisquare';

export const ROBUST_CHOICES: ReadonlyArray<{ value: RobustPsi; label: string; about: string }> = [
  { value: 'huber', label: 'Huber', about: 'Huber: points within 1.345 scale units of the line count fully, farther ones count less in proportion to their distance (never to nothing).' },
  { value: 'bisquare', label: 'Bisquare (Tukey)', about: 'Tukey bisquare: every point counts less the farther it lies, and a point beyond 4.685 scale units counts for nothing, so gross outliers have no pull.' },
];

/** The setting as it is kept: "huber" or "bisquare", or undefined. */
export const normalRobust = (v: unknown): RobustPsi | undefined => (v === 'huber' || v === 'bisquare' ? v : undefined);
