import type { ButtonHTMLAttributes, PropsWithChildren } from 'react'
import classNames from 'classnames'

export type ButtonVariant = 'primary' | 'secondary'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant: ButtonVariant
    fullWidth?: boolean
}

export default function Button({
    children,
    variant,
    className,
    fullWidth,
    ...rest
}: PropsWithChildren<Props>) {
    return (
        <button
            className={classNames(
                className,
                fullWidth ? 'w-full' : 'w-fit',
                'py-2 px-4 flex justify-center items-center gap-1 text-sm font-bold rounded-full outline outline-offset-2 transition-colors',
                {
                    'text-neutral-800 bg-rend-primary hover:bg-neutral-200 outline-white/10':
                        variant === 'primary',
                    'text-neutral-200 bg-rend-secondary hover:bg-neutral-700 outline-white/5':
                        variant === 'secondary',
                },
            )}
            {...rest}
        >
            {children}
        </button>
    )
}
