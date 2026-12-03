import { syncStoreOnce } from '../../shared/storeData';

/** Realm writes stay in the existing store sync. View-models call this instead of opening Realm. */
export const realmRepository = {
  syncStore(schema: string, storeId: number) {
    return syncStoreOnce(schema, storeId);
  },
};
