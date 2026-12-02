import { TooltipLabel } from '@/shared/TooltipLabel.tsx';

interface NicknamedProps {
  name: string | null;
  /** Empty or missing when there is no nickname. */
  nickname: string | null | undefined;
  secondary?: 'below' | 'tooltip';
}

// The official name always stays reachable: beneath the nickname, or in its tooltip.
export function Nicknamed({
  name,
  nickname,
  secondary = 'below',
}: NicknamedProps) {
  if (!nickname) {
    return name ? <>{name}</> : null;
  }

  if (!name) {
    return <>{nickname}</>;
  }

  if (secondary === 'tooltip') {
    return (
      <TooltipLabel
        focusable={false}
        label={nickname}
        screenReaderLabel={`${nickname} (${name})`}
        tooltip={name}
      />
    );
  }

  return (
    <>
      {nickname}
      <span className="block text-xs font-normal text-base-content/80">
        {name}
      </span>
    </>
  );
}
