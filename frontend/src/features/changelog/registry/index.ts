import type { ChangelogFeature, ChangelogVersion } from './types';
import { V1_0_CHANGELOG } from './v1_0';
import { V1_1_CHANGELOG } from './v1_1';
import { V1_2_CHANGELOG } from './v1_2';
import { V1_3_CHANGELOG } from './v1_3';
import { V1_4_CHANGELOG } from './v1_4';

export * from './types';

export const CHANGELOG_VERSIONS: ChangelogVersion[] = [
  V1_4_CHANGELOG,
  V1_3_CHANGELOG,
  V1_2_CHANGELOG,
  V1_1_CHANGELOG,
  V1_0_CHANGELOG,
];

export function getAllInteractiveDemos(): ChangelogFeature[] {
  return CHANGELOG_VERSIONS.flatMap((v) => v.features);
}

export function findFeatureById(id: string): ChangelogFeature | undefined {
  for (const version of CHANGELOG_VERSIONS) {
    const found = version.features.find((f) => f.id === id);
    if (found) return found;
  }
  return undefined;
}
