import classNames from 'classnames'
import { forwardRef, ComponentProps } from 'react'
import { Icon, Icon as IconType } from './Icon'

type InputProps = ComponentProps<'input'> & {
    icon?: IconType
}

const Input = forwardRef<HTMLInputElement, InputProps>(
    ({ className, type, icon, ...props }, ref) => {
        return (
            <div
                className={classNames(
                    'relative flex items-center w-full',
                    className,
                )}
            >
                {icon && (
                    <Icon
                        icon={icon}
                        color="#888888"
                        size={18}
                        className="absolute left-3 pointer-events-none"
                    />
                )}
                <input
                    type={type}
                    className={classNames(
                        'flex h-9 w-full rounded-md bg-rend-secondary px-3 py-1 text-base font-semibold text-white shadow-sm transition-colors file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-[#757575] focus-visible:outline-none focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
                        icon && 'pl-9',
                        className,
                    )}
                    ref={ref}
                    {...props}
                />
            </div>
        )
    },
)
Input.displayName = 'Input'

export { Input }
