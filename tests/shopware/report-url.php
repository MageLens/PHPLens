<?php
/*
 * Copyright (c)  PHPLens
 * SPDX-License-Identifier: Elastic-2.0
 * License: see LICENSE in the repository root.
 */

declare(strict_types=1);

function fetchReport(string $path, int $expected): string
{
    $request = curl_init(getenv('APP_URL') . $path);
    curl_setopt_array($request, [
        CURLOPT_CAINFO => '/state/caddy/pki/authorities/local/root.crt',
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 30,
        CURLOPT_NOPROXY => '*',
    ]);
    $body = curl_exec($request);
    $status = curl_getinfo($request, CURLINFO_RESPONSE_CODE);
    if ($body === false || $status !== $expected) {
        throw new RuntimeException("Public report $path returned HTTP $status; expected $expected. " . curl_error($request));
    }

    return $body;
}

$expected = (int) (getenv('EXPECTED_REPORT_STATUS') ?: '200');
$overview = fetchReport('/coverage/index.html', $expected);
if ($expected === 200) {
    if (!str_contains($overview, 'href="twig/index.html"')) {
        throw new RuntimeException('The published coverage overview does not link to the Twig report.');
    }
    $twig = fetchReport('/coverage/twig/index.html', 200);
    if (!str_contains($twig, '<h1>Twig line coverage</h1>')) {
        throw new RuntimeException('The published Twig report is missing its coverage heading.');
    }
} else {
    fetchReport('/coverage/twig/index.html', $expected);
}
echo "Public coverage overview and Twig report verified (HTTP $expected).\n";
