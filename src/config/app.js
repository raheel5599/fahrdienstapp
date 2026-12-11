import { medicalTripTypes, taxiTripTypes } from '../../supabase/functions/_shared/rideCategories.js';

export const APP_CONFIG = Object.freeze({
  name: 'TARIQ Zentrale',
  shortName: 'TARIQ Zentrale',
  domain: 'app.tariq-fahrdienst.de',
  logoUrl: '/tariq-zentrale-logo.jpeg',
  productMode: 'taxi_and_medical_transport',
  businessUnitCode: 'fahrdienst',
  tripTypes: [...medicalTripTypes, ...taxiTripTypes],
  dataVersion: 1
});

export const ROLES = Object.freeze({
  ADMIN: 'admin',
  OFFICE: 'office',
  DRIVER: 'driver'
});
