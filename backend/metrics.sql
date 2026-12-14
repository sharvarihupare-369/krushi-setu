SELECT feature, model, count(*) AS requests,
 round(avg(ms),2) AS mean_ms,
 CASE WHEN count(*) >= 20 THEN percentile_cont(.95) WITHIN GROUP (ORDER BY ms) END AS p95_ms,
 avg((NOT success)::int) AS failure_rate, avg(hit::int) AS cache_rate,
 sum(tokens_in) AS input_tokens, sum(tokens_out) AS output_tokens,
 CASE WHEN count(*) FILTER (WHERE NOT hit AND cost IS NULL)=0 THEN sum(cost) END AS estimated_cost
FROM ai_usage GROUP BY feature, model;
