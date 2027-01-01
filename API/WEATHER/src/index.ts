
export interface Env {}

type Units = "metric" | "imperial";

interface GeoLocation {
  id: number;
  name: string;
  country?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

interface WeatherResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  current?: Record<string, unknown>;
  hourly?: Record<string, unknown>;
  daily?: Record<string, unknown>;
}

const API_VERSION = "1.0.0";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400"
};

const WEATHER_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Moderate drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Moderate rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow",
  73: "Moderate snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Moderate rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail"
};

function json(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

function error(
  message: string,
  status = 400,
  details?: unknown
): Response {
  return json(
    {
      success: false,
      error: {
        message,
        ...(details !== undefined ? { details } : {})
      },
      version: API_VERSION
    },
    status,
    { "Cache-Control": "no-store" }
  );
}

async function fetchJSON<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "DEOS-Weather-API/1.0"
    },
    cf: {
      cacheTtl: 60,
      cacheEverything: true
    }
  } as RequestInit);

  if (!response.ok) {
    throw new Error(`Upstream service returned HTTP ${response.status}`);
  }

  return await response.json() as T;
}

async function geocode(city: string): Promise<GeoLocation[]> {
  const url = new URL(
    "https://geocoding-api.open-meteo.com/v1/search"
  );

  url.searchParams.set("name", city);
  url.searchParams.set("count", "5");
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");

  const result = await fetchJSON<{
    results?: GeoLocation[];
  }>(url.toString());

  return result.results ?? [];
}

function getUnits(units: string | null): Units | null {
  if (!units || units === "metric") return "metric";
  if (units === "imperial") return "imperial";
  return null;
}

function buildWeatherUrl(
  latitude: number,
  longitude: number,
  units: Units,
  days: number
): URL {
  const url = new URL(
    "https://api.open-meteo.com/v1/forecast"
  );

  url.searchParams.set("latitude", String(latitude));
  url.searchParams.set("longitude", String(longitude));
  url.searchParams.set("timezone", "auto");
  url.searchParams.set("forecast_days", String(days));

  url.searchParams.set(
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
      "surface_pressure",
      "wind_speed_10m",
      "wind_direction_10m",
      "wind_gusts_10m"
    ].join(",")
  );

  url.searchParams.set(
    "hourly",
    [
      "temperature_2m",
      "relative_humidity_2m",
      "precipitation_probability",
      "precipitation",
      "weather_code",
      "wind_speed_10m",
      "is_day"
    ].join(",")
  );

  url.searchParams.set(
    "daily",
    [
      "weather_code",
      "temperature_2m_max",
      "temperature_2m_min",
      "apparent_temperature_max",
      "apparent_temperature_min",
      "sunrise",
      "sunset",
      "uv_index_max",
      "precipitation_sum",
      "precipitation_probability_max",
      "wind_speed_10m_max"
    ].join(",")
  );

  if (units === "imperial") {
    url.searchParams.set("temperature_unit", "fahrenheit");
    url.searchParams.set("wind_speed_unit", "mph");
    url.searchParams.set("precipitation_unit", "inch");
  } else {
    url.searchParams.set("temperature_unit", "celsius");
    url.searchParams.set("wind_speed_unit", "kmh");
    url.searchParams.set("precipitation_unit", "mm");
  }

  return url;
}

function describeWeather(data: WeatherResponse) {
  const current = data.current ?? {};
  const code = Number(current.weather_code ?? -1);

  return {
    ...current,
    condition: WEATHER_CODES[code] ?? "Unknown"
  };
}

async function getWeather(
  latitude: number,
  longitude: number,
  units: Units,
  days: number
) {
  const url = buildWeatherUrl(
    latitude,
    longitude,
    units,
    days
  );

  const data = await fetchJSON<WeatherResponse>(url.toString());

  return {
    location: {
      latitude: data.latitude,
      longitude: data.longitude,
      timezone: data.timezone
    },
    current: describeWeather(data),
    hourly: data.hourly ?? {},
    daily: data.daily ?? {},
    units: {
      temperature: units === "metric" ? "°C" : "°F",
      wind: units === "metric" ? "km/h" : "mph",
      precipitation: units === "metric" ? "mm" : "in"
    },
    source: "Open-Meteo"
  };
}

async function resolveLocation(
  params: URLSearchParams
): Promise<GeoLocation> {
  const latValue = params.get("lat");
  const lonValue = params.get("lon");

  if (latValue !== null || lonValue !== null) {
    if (latValue === null || lonValue === null) {
      throw new Error("Both lat and lon are required.");
    }

    const latitude = Number(latValue);
    const longitude = Number(lonValue);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error("Invalid latitude or longitude.");
    }

    return {
      id: 0,
      name: "Custom coordinates",
      latitude,
      longitude,
      timezone: "auto"
    };
  }

  const city = params.get("city")?.trim();

  if (!city) {
    throw new Error(
      "Provide a city parameter or both lat and lon."
    );
  }

  if (city.length > 100) {
    throw new Error("City name is too long.");
  }

  const results = await geocode(city);

  if (results.length === 0) {
    throw new Error(`Location "${city}" was not found.`);
  }

  return results[0];
}

async function handleRequest(
  request: Request,
  env: Env
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const params = url.searchParams;

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS
    });
  }

  if (request.method !== "GET") {
    return error("Method not allowed. Use GET.", 405, {
      allowed: ["GET", "OPTIONS"]
    });
  }

  if (path === "/" || path === "/v1") {
    return json({
      success: true,
      name: "DEOS Weather API",
      version: API_VERSION,
      description: "Cross-platform weather REST API.",
      endpoints: {
        health: "/v1/health",
        geocode: "/v1/geocode?q=Bursa",
        weather: "/v1/weather?city=Bursa",
        forecast: "/v1/forecast?city=Bursa&days=7"
      },
      documentation: "/v1/docs",
      source: "Open-Meteo"
    });
  }

  if (path === "/v1/health") {
    return json({
      success: true,
      status: "operational",
      service: "DEOS Weather API",
      version: API_VERSION,
      timestamp: new Date().toISOString()
    });
  }

  if (path === "/v1/docs") {
    return json({
      success: true,
      name: "DEOS Weather API",
      version: API_VERSION,
      endpoints: [
        {
          method: "GET",
          path: "/v1/health",
          description: "API health check."
        },
        {
          method: "GET",
          path: "/v1/geocode?q=Bursa",
          description: "Search for locations."
        },
        {
          method: "GET",
          path: "/v1/weather?city=Bursa",
          description: "Get current weather and forecasts."
        },
        {
          method: "GET",
          path: "/v1/forecast?city=Bursa&days=7",
          description: "Get a multi-day forecast."
        }
      ],
      parameters: {
        city: "Location name.",
        q: "Geocoding search query.",
        lat: "Latitude.",
        lon: "Longitude.",
        days: "Forecast length, from 1 to 16.",
        units: "metric or imperial."
      },
      examples: [
        "/v1/weather?city=Bursa",
        "/v1/weather?city=London&units=imperial",
        "/v1/weather?lat=40.19&lon=29.06",
        "/v1/forecast?city=Istanbul&days=7"
      ]
    });
  }

  if (path === "/v1/geocode") {
    const query = params.get("q")?.trim();

    if (!query) {
      return error("Missing required parameter: q");
    }

    if (query.length > 100) {
      return error("Search query is too long.");
    }

    try {
      const results = await geocode(query);

      return json({
        success: true,
        query,
        count: results.length,
        results: results.map((location) => ({
          id: location.id,
          name: location.name,
          country: location.country,
          region: location.admin1,
          latitude: location.latitude,
          longitude: location.longitude,
          timezone: location.timezone
        })),
        source: "Open-Meteo"
      });
    } catch (err) {
      return error(
        "Geocoding service unavailable.",
        502,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  if (path === "/v1/weather" || path === "/v1/forecast") {
    const units = getUnits(params.get("units"));

    if (!units) {
      return error("Invalid units. Use metric or imperial.");
    }

    const daysValue = params.get("days");
    const days = daysValue === null ? 7 : Number(daysValue);

    if (
      !Number.isInteger(days) ||
      days < 1 ||
      days > 16
    ) {
      return error("days must be an integer between 1 and 16.");
    }

    try {
      const location = await resolveLocation(params);
      const weather = await getWeather(
        location.latitude,
        location.longitude,
        units,
        days
      );

      return json({
        success: true,
        location: {
          name: location.name,
          country: location.country ?? null,
          region: location.admin1 ?? null,
          latitude: location.latitude,
          longitude: location.longitude,
          timezone: weather.location.timezone
        },
        weather,
        version: API_VERSION,
        updated_at: new Date().toISOString()
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : String(err);

      const notFound = message.includes("was not found");

      return error(
        message,
        notFound ? 404 : 502
      );
    }
  }

  return error("Endpoint not found.", 404, {
    available: [
      "/v1/health",
      "/v1/geocode",
      "/v1/weather",
      "/v1/forecast",
      "/v1/docs"
    ]
  });
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext
  ): Promise<Response> {
    return handleRequest(request, env);
  }
} satisfies ExportedHandler<Env>;
