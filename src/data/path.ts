export function dataPath(key: string, basePath: string): string {
  return basePath === '.' ? key : `${basePath}/${key}`
}
