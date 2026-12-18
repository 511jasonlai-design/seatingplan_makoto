"use client";

import { createContext, useContext, useLayoutEffect, useState } from "react";
import { setApiLocation } from "@/lib/client";
import { isLocationId, locationName, locations, type LocationId } from "@/lib/locations";

const STORAGE_KEY = "zaseki-location";

type LocationContextValue = {
  id: LocationId;
  name: string;
  ready: boolean;
  setId: (id: LocationId) => void;
};

const LocationContext = createContext<LocationContextValue | null>(null);

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [id, setIdState] = useState<LocationId>("matsumae");
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLocationId(saved)) {
      setApiLocation(saved);
      setIdState(saved);
    } else {
      setApiLocation("matsumae");
    }
    setReady(true);
  }, []);

  function setId(next: LocationId) {
    setApiLocation(next);
    localStorage.setItem(STORAGE_KEY, next);
    setIdState(next);
  }

  return (
    <LocationContext.Provider value={{ id, name: locationName(id), ready, setId }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation(): LocationContextValue {
  const value = useContext(LocationContext);
  if (!value) throw new Error("location missing");
  return value;
}

export { locations };
