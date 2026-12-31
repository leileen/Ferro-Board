import { paletteHex } from '@/design-system/spaceTheme';
import { useT } from '@/i18n';
import type { Project } from '@/lib/types';

interface HomeProjectFiltersProps {
  projects: Project[];
  selectedProjectId: string | null;
  totalOpenCount: number;
  projectOpenCounts: Record<string, number>;
  onSelect: (projectId: string | null) => void;
}

export function HomeProjectFilters({
  projects,
  selectedProjectId,
  totalOpenCount,
  projectOpenCounts,
  onSelect,
}: HomeProjectFiltersProps) {
  const t = useT();
  const activeProjects = projects.filter((p) => !p.archived);
  if (activeProjects.length === 0) return null;

  return (
    <div
      role="group"
      aria-label={t('nav.projects')}
      className="fb-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
    >
      <button
        type="button"
        onClick={() => onSelect(null)}
        aria-pressed={selectedProjectId === null}
        className="fb-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-[11px] font-medium whitespace-nowrap"
        style={{
          borderRadius: 'var(--fb-radius-pill)',
          background:
            selectedProjectId === null
              ? 'var(--fb-primary-container)'
              : 'var(--fb-btn-secondary-bg)',
          color:
            selectedProjectId === null
              ? 'var(--fb-on-primary-container)'
              : 'var(--fb-on-surface-variant)',
          border:
            selectedProjectId === null
              ? '1px solid transparent'
              : '1px solid var(--fb-btn-secondary-border)',
          fontWeight: selectedProjectId === null ? 600 : 500,
        }}
      >
        <span>{t('home.filterAll')}</span>
        <span className="tabular-nums opacity-75">{totalOpenCount}</span>
      </button>

      {activeProjects.map((project) => {
        const selected = selectedProjectId === project.id;
        const dotColor = project.theme_colors[0] ?? paletteHex(project.color);
        const count = projectOpenCounts[project.id] ?? 0;
        return (
          <button
            key={project.id}
            type="button"
            onClick={() => onSelect(selected ? null : project.id)}
            aria-pressed={selected}
            className="fb-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 px-3 text-[11px] font-medium whitespace-nowrap"
            style={{
              borderRadius: 'var(--fb-radius-pill)',
              background: selected
                ? 'var(--fb-primary-container)'
                : 'var(--fb-btn-secondary-bg)',
              color: selected
                ? 'var(--fb-on-primary-container)'
                : 'var(--fb-on-surface-variant)',
              border: selected
                ? '1px solid transparent'
                : '1px solid var(--fb-btn-secondary-border)',
              fontWeight: selected ? 600 : 500,
            }}
          >
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: dotColor }}
            />
            <span className="max-w-[140px] truncate">{project.name}</span>
            <span className="tabular-nums opacity-75">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
