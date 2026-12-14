const SKILL_LEVEL_LABELS = ['E급', 'D급', 'C급', 'B급', 'A급', 'S급'];

export function skillLevelLabel(level: number): string {
  return SKILL_LEVEL_LABELS[level] ?? '급수 미정';
}

export function genderLabel(gender: string): string {
  return gender === 'male' ? '남' : gender === 'female' ? '여' : '';
}
