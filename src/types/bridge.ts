export type VtoMode = 'standalone' | 'embed';

export interface LaunchParams {
  sku: string | null;
  mode: VtoMode;
  debug: boolean;
}

export type InboundBridgeMessage =
  | { type: 'VTO_SET_SKU'; payload: { sku: string } }
  | { type: 'VTO_CLOSE' };

export type OutboundBridgeMessage =
  | { type: 'VTO_READY'; payload: { mode: VtoMode; activeSku: string | null } }
  | { type: 'VTO_SKU_CHANGED'; payload: { sku: string; familyId: string } }
  | { type: 'VTO_WISHLIST'; payload: { sku: string } }
  | { type: 'VTO_ADD_TO_CART'; payload: { sku: string } }
  | { type: 'VTO_SNAPSHOT'; payload: { sku: string; dataUrl: string } }
  | { type: 'VTO_CLOSE' }
  | { type: 'VTO_ERROR'; payload: { code: string; message: string } };
