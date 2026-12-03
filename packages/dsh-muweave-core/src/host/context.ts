/** Narrow structural seam used by domain handlers. The service supplies the concrete stores. */
export interface HostHandlerContext {
  [key: string]: any
}
