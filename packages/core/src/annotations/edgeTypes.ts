/** One of the two edges of an annotation. */
export type AnnotationEdge = 'start' | 'end';

/** What limits an edge, whoever moves it. */
export interface AnnotationEdgeLimits {
  /** An edge that touches a neighbour's carries it along; else the neighbour is a hard stop. */
  linkEndpoints: boolean;
  /** How far an end may be moved, in seconds. Default: no end but the limit of an annotation's times. */
  duration?: number;
}
