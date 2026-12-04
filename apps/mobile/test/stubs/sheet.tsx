import React from 'react';
// Sheet renders children only when visible — matches the real component contract.
export function Sheet({visible, children}: any) {
  return visible ? <>{children}</> : null;
}
