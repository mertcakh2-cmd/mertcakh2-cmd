
export interface Env {}

const GEO = "https://geocoding-api.open-meteo.com/v1/search";
const API = "https://api.open-meteo.com/v1/forecast";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

const conditions: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Heavy drizzle",
  61: "Light rain",
  63: "Moderate rain",
  65: "Heavy rain",
  71: "Light snow",
  73: "Moderate snow",
  75: "Heavy snow",
  80: "Rain showers",
  81: "Moderate rain showers",
  82: "Heavy rain showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Severe thunderstorm"
};

const respond = (
  data: unknown,
  status = 200,
  extra: HeadersInit = {}
) => new Response(JSON.stringify(data, null, 2), {
  status,
  headers: { ...headers, ...extra }
});

async function getPlace(url: URL) {
  const lat = url.searchParams.get("lat");
  const lon = url.searchParams.get("lon");

  if (lat !== null || lon !== null) {
    const latitude = Number(lat);
    const longitude = Number(lon);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180
    ) {
      throw new Error("Invalid latitude or longitude.");
    }

    return {
      name: "Coordinates",
      latitude,
      longitude
    };
  }

  const city = url.searchParams.get("city")?.trim();

  if (!city) {
    throw new Error("Provide city or lat and lon.");
  }

  const geo = new URL(GEO);
  geo.searchParams.set("name", city);
  geo.searchParams.set("count", "1");
  geo.searchParams.set("language", "en");
  geo.searchParams.set("format", "json");

  const response = await fetch(geo);

  if (!response.ok) {
    throw new Error("Geocoding service unavailable.");
  }

  const data = await response.json() as {
    results?: Array<{
      name: string;
      latitude: number;
      longitude: number;
      country?: string;
      admin1?: string;
    }>;
  };

  const place = data.results?.[0];

  if (!place) {
    throw new Error(`Location "${city}" not found.`);
  }

  return place;
}

async function getWeather(url: URL, forecast: boolean) {
  const place = await getPlace(url);

  const imperial =
    url.searchParams.get("units") === "imperial";

  const requestedDays = Number(
    url.searchParams.get("days") || 7
  );

  const days = Math.min(
    16,
    Math.max(1, Number.isFinite(requestedDays) ? requestedDays : 7)
  );

  const api = new URL(API);

  api.searchParams.set("latitude", String(place.latitude));
  api.searchParams.set("longitude", String(place.longitude));
  api.searchParams.set("timezone", "auto");

  api.searchParams.set(
    "temperature_unit",
    imperial ? "fahrenheit" : "celsius"
  );

  api.searchParams.set(
    "wind_speed_unit",
    imperial ? "mph" : "kmh"
  );

  api.searchParams.set(
    "precipitation_unit",
    imperial ? "inch" : "mm"
  );

  api.searchParams.set(
    "current",
    [
      "temperature_2m",
      "relative_humidity_2m",
      "apparent_temperature",
      "is_day",
      "precipitation",
      "rain",
      "showers",
      "snowfall",
      "weather_code",
      "cloud_cover",
      "pressure_msl",
      "wind_speed_10m",
      "wind_direction_10m",
      "wind_gusts_10m"
    ].join(",")
  );

  api.searchParams.set(
    "hourly",
    [
      "temperature_2m",
      "relative_humidity_2m",
      "precipitation_probability",
      "precipitation",
      "weather_code",
      "wind_speed_10m"
    ].join(",")
  );

  api.searchParams.set(
    "daily",
    [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "sunrise",
      "sunset",
      "uv_index_max",
      "precipitation_sum",
      "precipitation_probability_max",
      "wind_speed_10m_max"
    ].join(",")
  );

  api.searchParams.set(
    "forecast_days",
    String(forecast ? days : 1)
  );

  const response = await fetch(api);

  if (!response.ok) {
    throw new Error("Weather provider request failed.");
  }

  const data = await response.json() as Record<string, any>;
  const current = data.current;

  return {
    location: {
      name: place.name,
      region: place.admin1 ?? null,
      country: place.country ?? null,
      latitude: place.latitude,
      longitude: place.longitude,
      timezone: data.timezone
    },

    units: imperial ? "imperial" : "metric",

    current: current ? {
      ...current,
      condition:
        conditions[current.weather_code] ?? "Unknown"
    } : null,

    ...(forecast ? {
      hourly: data.hourly,
      daily: data.daily
    } : {}),

    source: "Open-Meteo",
    attribution: "https://open-meteo.com/",
    updated_at: new Date().toISOString()
  };
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    if (request.method !== "GET") {
      return respond({
        error: "method_not_allowed",
        message: "Use GET."
      }, 405);
    }

    try {
      if (
        url.pathname === "/" ||
        url.pathname === "/v1/health"
      ) {
        return respond({
          name: "DEOS Weather API",
          version: "1.0.0",
          status: "online",
          endpoints: [
            "/v1/weather",
            "/v1/forecast",
            "/v1/geocode",
            "/v1/health"
          ]
        });
      }

      if (url.pathname === "/v1/geocode") {
        const query = url.searchParams.get("q")?.trim();

        if (!query) {
          return respond({
            error: "missing_query",
            message: "Provide ?q=London."
          }, 400);
        }

        const geo = new URL(GEO);
        geo.searchParams.set("name", query);
        geo.searchParams.set("count", "5");
        geo.searchParams.set("language", "en");
        geo.searchParams.set("format", "json");

        const response = await fetch(geo);

        if (!response.ok) {
          throw new Error("Geocoding failed.");
        }

        const data = await response.json() as {
          results?: Array<Record<string, unknown>>;
        };

        return respond({
          results: (data.results ?? []).map(place => ({
            name: place.name,
            country: place.country,
            country_code: place.country_code,
            region: place.admin1,
            latitude: place.latitude,
            longitude: place.longitude,
            timezone: place.timezone
          }))
        });
      }

      if (url.pathname === "/v1/weather") {
        return respond(
          await getWeather(url, false),
          200,
          { "Cache-Control": "public, max-age=300" }
        );
      }

      if (url.pathname === "/v1/forecast") {
        return respond(
          await getWeather(url, true),
          200,
          { "Cache-Control": "public, max-age=300" }
        );
      }

      return respond({
        error: "not_found",
        message: "Endpoint not found. See API documentation."
      }, 404);

    } catch (error) {
      return respond({
        error: "request_error",
        message: error instanceof Error
          ? error.message
          : "Unexpected error."
      }, 400);
    }
  }
};
