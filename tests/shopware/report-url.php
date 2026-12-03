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
$source = 'custom/plugins/CoverageProbe/src/Resources/views/storefront/probe.html.twig';
$template = 'template-' . hash('sha256', $source) . '.html';
if ($expected === 200) {
    if (!str_contains($overview, 'href="twig/index.html"')) {
        throw new RuntimeException('The published coverage overview does not link to the Twig report.');
    }
    $twig = fetchReport('/coverage/twig/index.html', 200);
    if (!str_contains($twig, '<h1>Twig line coverage</h1>')) {
        throw new RuntimeException('The published Twig report is missing its coverage heading.');
    }
    if (!str_contains($twig, 'href="' . $template . '"')
        || !str_contains(fetchReport('/coverage/twig/' . $template, 200), '<h2>Block definitions</h2>')) {
        throw new RuntimeException('The published Twig report is missing the annotated probe.');
    }
} else {
    fetchReport('/coverage/twig/index.html', $expected);
    fetchReport('/coverage/twig/' . $template, $expected);
}
echo "Public coverage overview and Twig report verified (HTTP $expected).\n";
