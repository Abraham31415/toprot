import { Fragment } from "react";

/** Text that breaks at its spaces only, so "t-test" stays in one piece. */
export const Words = ({ children, at = "whitespace-nowrap" }: { children: string; at?: string }) =>
  children.split(" ").map((w, i) => <Fragment key={i}>{i > 0 && " "}<span className={at}>{w}</span></Fragment>);
