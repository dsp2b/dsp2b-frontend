import React from "react";
import copy from "copy-to-clipboard";

export interface CopyToClipboardProps {
  text: string;
  onCopy?: (text: string, result: boolean) => void;
  children: React.ReactElement<{ onClick?: (e: React.MouseEvent) => void }>;
}

export const CopyToClipboard: React.FC<CopyToClipboardProps> = ({
  text,
  onCopy,
  children,
}) => {
  const child = React.Children.only(children);
  return React.cloneElement(child, {
    onClick: (event: React.MouseEvent) => {
      void Promise.resolve(copy(text)).then((result) => {
        onCopy?.(text, result);
      });
      child.props.onClick?.(event);
    },
  });
};

export default CopyToClipboard;
