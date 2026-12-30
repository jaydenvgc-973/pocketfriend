/**
 * HomeSectionHeading — a visual organizer for the homepage: the section's name in bold white,
 * with a thin purple line running out to the right. It introduces no page, destination or data
 * category; it only groups the content already beneath it.
 */
export default function HomeSectionHeading({ title }) {
  return (
    <div className="flex items-center gap-3 pt-1">
      <h2 className="text-lg font-bold text-foreground tracking-tight whitespace-nowrap">{title}</h2>
      <span className="h-px flex-1 bg-primary/60" aria-hidden="true" />
    </div>
  );
}