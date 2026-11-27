/**
 * Official colours: five per stage (and five for the master's section). Every subject of a stage takes
 * one of them, in order, so booklets of different subjects never look alike. The admin can choose
 * another of the stage's colours for a subject (catalog.colors / the subject's own colour).
 */
export const STAGE_COLORS: Record<string, string[]> = {
  stage1: ['#2563EB', '#0891B2', '#4F46E5', '#0D9488', '#7C3AED'],
  stage2: ['#059669', '#0E7490', '#65A30D', '#0F766E', '#1D4ED8'],
  stage3: ['#9333EA', '#DB2777', '#7C3AED', '#C026D3', '#E11D48'],
  stage4: ['#EA580C', '#DC2626', '#D97706', '#B45309', '#BE185D'],
  stage5: ['#6D3BEA', '#2452DB', '#0E8F8F', '#B4568A', '#C2410C'],
  master: ['#B8860B', '#1E3A8A', '#0F766E', '#9F1239', '#4338CA'],
};

/** Gradients for text ads on the home screen. */
export const AD_GRADIENTS: [string, string][] = [
  ['#5B4CF0', '#3A2FD0'],
  ['#0EA5E9', '#2563EB'],
  ['#10B981', '#0F766E'],
  ['#F59E0B', '#EA580C'],
  ['#EC4899', '#9333EA'],
  ['#111827', '#374151'],
  ['#B8860B', '#7C2D12'],
  ['#E11D48', '#9F1239'],
];
