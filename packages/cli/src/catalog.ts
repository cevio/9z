// Installation order for a whole machine. Individual services still start independently.
export const servicePackages: readonly string[] = [
  '@9z/configs-server',
  '@9z/home-server',
  '@9z/auth-center-server',
  '@9z/user-center-server',
  '@9z/admin-server',
  '@9z/blog-server',
  '@9z/media-server',
  '@9z/resources-server',
  '@9z/resume-server',
  '@9z/gateway-server',
]

export function order<T extends { name: string }>(items: readonly T[]) {
  const priority = (name: string) => {
    const index = servicePackages.indexOf(name)
    return index < 0 ? servicePackages.length : index
  }
  return items.slice().sort((a, b) => priority(a.name) - priority(b.name))
}
