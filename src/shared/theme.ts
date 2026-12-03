export type ThemeColors = {
  id: string;
  name: string;
  page: string;
  card: string;
  ink: string;
  muted: string;
  line: string;
  primary: string;
  onPrimary: string;
  soft: string;
  header: string;
  headerOn: string;
  mark: string;
  markInk: string;
};

/** Plain black, white, and gray. */
export const AQUA: ThemeColors = {
  id: 'plain',
  name: 'Plain',
  page: '#f5f5f5',
  card: '#ffffff',
  ink: '#111111',
  muted: '#737373',
  line: '#e5e5e5',
  primary: '#111111',
  onPrimary: '#ffffff',
  soft: '#f0f0f0',
  header: '#111111',
  headerOn: '#f0f0f0',
  mark: '#111111',
  markInk: '#ffffff',
};
