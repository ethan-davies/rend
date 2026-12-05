import classNames from 'classnames'
import type { ComponentProps } from 'react'

function Skeleton({ className, ...props }: ComponentProps<'div'>) {
    return (
        <div
            data-slot="skeleton"
            className={classNames(
                'animate-pulse rounded-md bg-rend-secondary',
                className,
            )}
            {...props}
        />
    )
}

export { Skeleton }
