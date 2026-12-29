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
$fixtures = [
    'coverage-probe' => [
        'php' => 'custom/plugins/CoverageProbe/src/Controller/ProbeController.php',
        'js' => 'custom/plugins/CoverageProbe/src/Resources/app/storefront/src/main.js',
        'twig' => 'custom/plugins/CoverageProbe/src/Resources/views/storefront/probe.html.twig',
    ],
    'openblogware' => [
        'php' => 'custom/plugins/WerklOpenBlogware/src/Controller/BlogController.php',
        'js' => 'custom/plugins/WerklOpenBlogware/src/Resources/app/administration/src/init/cms-page-type.init.js',
        'twig' => 'custom/plugins/WerklOpenBlogware/src/Resources/views/storefront/component/blog/listing.html.twig',
    ],
];
$fixture = getenv('REPORT_FIXTURE') ?: 'coverage-probe';
if (!isset($fixtures[$fixture])) {
    throw new RuntimeException("Unknown report fixture: $fixture");
}
$overview = fetchReport('/coverage/index.html', $expected);
fetchReport('/coverage/report.css', $expected);
fetchReport('/coverage/tree.js', $expected);
$sources = $fixtures[$fixture];
foreach (['php', 'js', 'js-application', 'js-libraries', 'twig'] as $report) {
    $index = fetchReport("/coverage/$report/index.html", $expected);
    if ($expected === 200 && (!str_contains($index, 'href="../report.css"')
        || !str_contains($overview, "href=\"$report/index.html\""))) {
        throw new RuntimeException("Public report $report is missing its shared stylesheet or overview link.");
    }
    if (!isset($sources[$report])) {
        continue;
    }

    $prefix = $report === 'twig' ? 'template' : 'source';
    $source = $prefix . '-' . hash('sha256', $sources[$report]) . '.html';
    $body = fetchReport("/coverage/$report/$source", $expected);
    if ($expected === 200) {
        preg_match('~<script type="application/json" id="coverage-data">(.*?)</script>~s', $index, $matches);
        $directory = json_decode($matches[1] ?? '{}', true, flags: JSON_THROW_ON_ERROR);
        if (!in_array($source, array_column($directory['files'] ?? [], 'href'), true)
            || !str_contains($body, 'aria-label="Original source"')) {
            throw new RuntimeException("Public report $report is missing its annotated source for {$sources[$report]}.");
        }
    }
}
echo "Public coverage overview, shared theme, and source pages verified ($fixture, HTTP $expected).\n";
