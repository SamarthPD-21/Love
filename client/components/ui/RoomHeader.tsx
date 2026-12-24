interface RoomHeaderProps {
  title: string;
  subtitle: string;
  emoji?: string;
}

export function RoomHeader({ title, subtitle, emoji }: RoomHeaderProps) {
  return (
    <header className="flex items-center gap-3">
      {emoji && (
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-lg">
          {emoji}
        </span>
      )}
      <div className="min-w-0">
        <h1 className="type-title">{title}</h1>
        <p className="truncate text-sm text-muted-foreground">{subtitle}</p>
      </div>
    </header>
  );
}
