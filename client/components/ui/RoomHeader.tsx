interface RoomHeaderProps {
  title: string;
  subtitle: string;
  emoji?: string;
}

export function RoomHeader({ title, subtitle, emoji }: RoomHeaderProps) {
  return (
    <header>
      <div className="flex items-center gap-3">
        {emoji && (
          <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-lg">
            {emoji}
          </span>
        )}
        <h1 className="type-title min-w-0">{title}</h1>
      </div>
      <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
    </header>
  );
}
