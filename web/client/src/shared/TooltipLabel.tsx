import { useViewerVisible } from '@/shared/auth/ViewerBoundary.tsx';
import type {
  CSSProperties,
  HTMLAttributes,
  ReactNode,
  Ref,
  MouseEvent,
} from 'react';
import { cloneElement, isValidElement, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  autoUpdate,
  arrow,
  flip,
  FloatingPortal,
  useFloatingPortalNode,
  offset,
  shift,
  safePolygon,
  size,
  useClick,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useRole,
  useMergeRefs,
} from '@floating-ui/react';

type TooltipChildProps = HTMLAttributes<HTMLElement> & {
  'data-tooltip-placement'?: string;
  ref?: Ref<HTMLElement>;
};

interface TooltipLabelProps {
  asChild?: boolean;
  className?: string;
  clickToOpen?: boolean;
  /**
   * Keeps repeated display values, such as table cells, out of the Tab order
   * while retaining their hover tooltip. Pair with screenReaderLabel when the
   * tooltip adds context that must be available to assistive technology.
   */
  focusable?: boolean;
  focusEnabled?: boolean;
  hoverEnabled?: boolean;
  label: ReactNode;
  labelClassName?: string;
  onOpenChange?: (open: boolean) => void;
  open?: boolean;
  placement?: 'bottom' | 'left' | 'right' | 'top';
  screenReaderLabel?: string;
  tooltip?: ReactNode;
  variant?: 'card' | 'default';
}

export function TooltipLabel({
  asChild = false,
  className,
  clickToOpen = false,
  focusable = true,
  focusEnabled = true,
  hoverEnabled = true,
  label,
  labelClassName,
  onOpenChange,
  open: controlledOpen,
  placement = 'top',
  screenReaderLabel,
  tooltip,
  variant = 'default',
}: TooltipLabelProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = useViewerVisible() && (controlledOpen ?? internalOpen);
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [arrowElement, setArrowElement] = useState<HTMLDivElement | null>(null);
  const {
    context,
    floatingStyles,
    middlewareData,
    placement: resolvedPlacement,
    refs: { setFloating, setReference },
  } = useFloating({
    middleware: [
      offset(12),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      arrow({ element: arrowElement }),
      size({
        apply({ availableHeight, elements }) {
          if (variant === 'card') {
            elements.floating.style.maxHeight = `${Math.max(80, availableHeight)}px`;
          }
        },
        padding: 8,
      }),
    ],
    onOpenChange: setOpen,
    open,
    placement,
    whileElementsMounted: autoUpdate,
  });
  const dialog = context.elements.domReference?.closest('dialog') ?? null;
  const enabled = Boolean(tooltip);
  const hover = useHover(context, {
    delay: { close: variant === 'card' ? 100 : 0, open: 150 },
    enabled: enabled && hoverEnabled,
    handleClose:
      variant === 'card'
        ? safePolygon({ blockPointerEvents: false })
        : undefined,
    move: false,
  });
  const focus = useFocus(context, { enabled: enabled && focusEnabled });
  const click = useClick(context, { enabled: enabled && clickToOpen });
  const dismiss = useDismiss(context, {
    enabled,
    referencePress: !clickToOpen,
  });
  const role = useRole(context, { enabled, role: 'tooltip' });
  const { getFloatingProps, getReferenceProps } = useInteractions([
    hover,
    focus,
    click,
    dismiss,
    role,
  ]);

  const triggerClasses = ['tooltip-trigger'];
  const child =
    asChild && isValidElement<TooltipChildProps>(label) ? label : null;
  const referenceRef = useMergeRefs([setReference, child?.props.ref]);

  if (!tooltip) {
    return <>{label}</>;
  }

  const labelClasses = ['tooltip-label'];

  if (className) {
    triggerClasses.push(className);
  }
  if (labelClassName) {
    labelClasses.push(labelClassName);
  }

  const staticSideByPlacement = {
    bottom: 'top',
    left: 'right',
    right: 'left',
    top: 'bottom',
  } as const;
  const basePlacement = resolvedPlacement.split(
    '-'
  )[0] as keyof typeof staticSideByPlacement;
  const staticSide = staticSideByPlacement[basePlacement];
  const arrowStyle: CSSProperties = {};

  if (middlewareData.arrow?.x != null) {
    arrowStyle.left = `${middlewareData.arrow.x}px`;
  }

  if (middlewareData.arrow?.y != null) {
    arrowStyle.top = `${middlewareData.arrow.y}px`;
  }

  arrowStyle[staticSide] = '-5px';

  const reference = child ? (
    cloneElement(child, {
      ...getReferenceProps({
        ...child.props,
        onClick: (event: MouseEvent<HTMLElement>) => {
          if (!clickToOpen) {
            setOpen(false);
          }
          child.props.onClick?.(event);
        },
        ref: referenceRef,
      }),
      'data-tooltip-placement': placement,
    })
  ) : (
    <span
      {...getReferenceProps({
        className: triggerClasses.join(' '),
        tabIndex: focusable ? 0 : undefined,
      })}
      data-tooltip-placement={placement}
      ref={setReference}
    >
      <span className={labelClasses.join(' ')}>{label}</span>
      {screenReaderLabel ? (
        <span className="sr-only">{screenReaderLabel}</span>
      ) : null}
    </span>
  );

  return (
    <>
      {reference}
      {open ? (
        <TooltipPortal dialog={dialog}>
          <div
            {...getFloatingProps({
              className:
                variant === 'card'
                  ? 'z-[200] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-md border border-main-border bg-base-100 p-4 text-sm leading-normal text-base-content shadow-lg'
                  : 'floating-tooltip',
              style: floatingStyles,
            })}
            ref={setFloating}
          >
            {variant !== 'card' && (
              <div
                aria-hidden="true"
                className="floating-tooltip-arrow"
                ref={setArrowElement}
                style={arrowStyle}
              />
            )}
            {tooltip}
          </div>
        </TooltipPortal>
      ) : null}
    </>
  );
}

function TooltipPortal({
  children,
  dialog,
}: {
  children: ReactNode;
  dialog: HTMLDialogElement | null;
}) {
  return dialog ? (
    <DialogTooltipPortal dialog={dialog}>{children}</DialogTooltipPortal>
  ) : (
    <FloatingPortal>{children}</FloatingPortal>
  );
}

function DialogTooltipPortal({
  children,
  dialog,
}: {
  children: ReactNode;
  dialog: HTMLDialogElement;
}) {
  const portalNode = useFloatingPortalNode({ root: dialog });
  useLayoutEffect(() => {
    // Keep help in the native top layer without adding a grid item to the modal.
    if (portalNode) {
      portalNode.style.setProperty('display', 'contents');
    }
    const preventNativeCancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
      }
    };
    // Dismissing help must not also trigger the browser's native dialog cancel.
    dialog.addEventListener('keydown', preventNativeCancel, true);
    return () =>
      dialog.removeEventListener('keydown', preventNativeCancel, true);
  }, [dialog, portalNode]);
  return portalNode ? createPortal(children, portalNode) : null;
}
