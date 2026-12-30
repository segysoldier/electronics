import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral';

// Colours follow Indian wiring: blue for actions, yellow for attention, red for money owed, green for safe.
export const shopTheme = defineTheme({
  name: 'shop',
  extends: neutralTheme,
  tokens: {
    '--color-accent': ['#1746a2', '#8fb2ff'],
    '--color-on-accent': ['#ffffff', '#0b1a38'],
    '--color-text-accent': ['#1746a2', '#8fb2ff'],
    '--color-background-body': ['#eef1f6', '#0e1218'],
  },
});
