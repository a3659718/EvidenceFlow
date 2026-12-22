import type { useRouter } from 'next/navigation';

/**
 * A path Next's typed routes will accept.
 *
 * Typed routes are generated from the files on disk, and Next exports no
 * public name for the resulting union, so a path that was validated at runtime
 * — a tab's stored href, a sidebar entry built from a project id — cannot be
 * proved to the type checker. The cast is therefore unavoidable; what is
 * avoidable is scattering `as never` through the components.
 *
 * Every caller must have checked the string first. For tabs that is
 * `isValidTabHref`, which refuses anything outside the project; for the
 * sidebar the paths are built from a project id this request already resolved.
 */
export type AppRoute = Parameters<ReturnType<typeof useRouter>['push']>[0];

export function appRoute(href: string): AppRoute {
  return href as AppRoute;
}
